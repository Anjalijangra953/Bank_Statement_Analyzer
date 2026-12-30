import type { TransactionRecord } from '../types/transaction';

export function formatINR(amount: number | null): string {
  if (amount === null || !Number.isFinite(amount)) {
    return 'Not available';
  }
  const abs = Math.abs(amount);
  const formatted = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs);
  return amount < 0 ? `-${formatted}` : formatted;
}

export function formatINRPlain(amount: number | null): string {
  if (amount === null || !Number.isFinite(amount)) {
    return '';
  }
  return amount.toFixed(2);
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractRefToken(notes: string): string | null {
  if (!notes || notes.toLowerCase() === 'not available') return null;
  const match = notes.match(/\b(?:utr|ref|txn|txnid|rrn|upi)[:\s#-]*([a-z0-9]{8,24})\b/i);
  if (match && match[1]) {
    return match[1].toLowerCase();
  }
  const longDigits = notes.match(/\b\d{12,18}\b/);
  return longDigits ? longDigits[0] : null;
}

/**
 * Flags potential duplicate transactions across the full list by matching
 * either an identical transaction reference token + amount, or identical
 * date + amount + normalized description.
 */
export function markDuplicates(records: TransactionRecord[]): TransactionRecord[] {
  const seenByKey = new Map<string, string>();
  const seenByRef = new Map<string, string>();

  return records.map((record) => {
    const cleanDate = normalizeText(record.date);
    const hasAmount = record.amount !== null && Number.isFinite(record.amount);
    const amountKey = hasAmount ? record.amount!.toFixed(2) : 'na';
    const cleanDesc = normalizeText(record.description);
    const refToken = extractRefToken(record.notes);

    let duplicateOfId: string | undefined;
    let duplicateReason: string | undefined;

    if (refToken && hasAmount) {
      const refKey = `${refToken}|${amountKey}`;
      const existing = seenByRef.get(refKey);
      if (existing) {
        duplicateOfId = existing;
        duplicateReason = 'Matches reference ID and amount of an earlier entry';
      } else {
        seenByRef.set(refKey, record.id);
      }
    }

    if (
      !duplicateOfId &&
      cleanDate &&
      cleanDate !== 'not available' &&
      hasAmount &&
      cleanDesc &&
      cleanDesc !== 'not available'
    ) {
      const compositeKey = `${cleanDate}|${amountKey}|${cleanDesc}`;
      const existing = seenByKey.get(compositeKey);
      if (existing) {
        duplicateOfId = existing;
        duplicateReason = 'Matches date, amount, and description of an earlier entry';
      } else {
        seenByKey.set(compositeKey, record.id);
      }
    }

    return {
      ...record,
      isDuplicate: Boolean(duplicateOfId),
      duplicateOfId,
      duplicateReason,
    };
  });
}

function escapeCsvCell(raw: string, protectFormulas: boolean): string {
  let value = raw ?? '';
  if (protectFormulas && /^[=+\-@\t\r]/.test(value)) {
    value = `'${value}`;
  }
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Generates an RFC 4180 compliant CSV string with exact required columns:
 * Date, Description, Amount, Category, Notes.
 */
export function buildTransactionsCsv(records: TransactionRecord[]): string {
  const header = ['Date', 'Description', 'Amount', 'Category', 'Notes'].join(',');
  const rows = records.map((row) => {
    const dateCell = escapeCsvCell(row.date || 'Not available', true);
    const descCell = escapeCsvCell(row.description || 'Not available', true);
    const amountStr =
      row.amount !== null && Number.isFinite(row.amount)
        ? formatINRPlain(row.amount)
        : 'Not available';
    const amountCell = escapeCsvCell(amountStr, false);
    const categoryCell = escapeCsvCell(row.category || 'Others', true);
    const notesCell = escapeCsvCell(row.notes || 'Not available', true);
    return [dateCell, descCell, amountCell, categoryCell, notesCell].join(',');
  });

  // Include UTF-8 BOM so spreadsheet software opens Unicode characters reliably.
  return `\uFEFF${[header, ...rows].join('\r\n')}`;
}

export function triggerCsvDownload(csvContent: string, fileName?: string): void {
  const today = new Date().toISOString().slice(0, 10);
  const targetName = fileName || `bank-statement-transactions-${today}.csv`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = targetName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function computeSummary(records: TransactionRecord[]) {
  let totalCredits = 0;
  let totalDebits = 0;
  let creditCount = 0;
  let debitCount = 0;
  let lowConfidenceCount = 0;
  let duplicateCount = 0;

  for (const r of records) {
    if (r.amount !== null && Number.isFinite(r.amount)) {
      if (r.amount > 0) {
        totalCredits += r.amount;
        creditCount += 1;
      } else if (r.amount < 0) {
        totalDebits += Math.abs(r.amount);
        debitCount += 1;
      }
    }
    if (r.confidence === 'low') lowConfidenceCount += 1;
    if (r.isDuplicate) duplicateCount += 1;
  }

  return {
    totalTransactions: records.length,
    totalCredits,
    totalDebits,
    creditCount,
    debitCount,
    netFlow: totalCredits - totalDebits,
    lowConfidenceCount,
    duplicateCount,
  };
}
