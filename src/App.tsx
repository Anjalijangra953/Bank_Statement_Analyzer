import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { SummaryCards } from './components/SummaryCards';
import { TransactionTable } from './components/TransactionTable';
import { UploadSection } from './components/UploadSection';
import type {
  ExtractApiResponse,
  TransactionRecord,
  UploadedFileItem,
} from './types/transaction';
import {
  buildTransactionsCsv,
  computeSummary,
  markDuplicates,
  triggerCsvDownload,
} from './utils/transactions';

const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024;
const ALLOWED_EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg'];
const ALLOWED_MIMES = new Set(['application/pdf', 'image/png', 'image/jpeg']);

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function isSupportedFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return ALLOWED_MIMES.has(file.type) || ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export default function App() {
  const [files, setFiles] = useState<UploadedFileItem[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [isExtracting, setIsExtracting] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [lastExportNotice, setLastExportNotice] = useState<string | null>(null);

  const summary = useMemo(() => computeSummary(transactions), [transactions]);

  const handleAddFiles = (incoming: FileList | File[]) => {
    setGlobalError(null);
    const list = Array.from(incoming);
    const rejectedMessages: string[] = [];
    const nextItems: UploadedFileItem[] = [];

    for (const file of list) {
      if (!isSupportedFile(file)) {
        rejectedMessages.push(`"${file.name}" is not a supported format (PDF, PNG, JPG, JPEG only).`);
        continue;
      }
      if (file.size === 0) {
        rejectedMessages.push(`"${file.name}" is empty and cannot be processed.`);
        continue;
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        rejectedMessages.push(`"${file.name}" exceeds the 15 MB file size limit.`);
        continue;
      }
      const alreadyAdded = files.some(
        (existing) =>
          existing.file.name === file.name &&
          existing.file.size === file.size &&
          existing.file.lastModified === file.lastModified
      );
      if (alreadyAdded) {
        continue;
      }

      nextItems.push({
        id: makeId('file'),
        file,
        status: 'ready',
      });
    }

    if (rejectedMessages.length > 0) {
      setGlobalError(rejectedMessages.join(' '));
    }

    if (nextItems.length > 0) {
      setFiles((prev) => [...prev, ...nextItems]);
    }
  };

  const handleRemoveFile = (id: string) => {
    setFiles((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClearFiles = () => {
    setFiles([]);
    setGlobalError(null);
  };

  const handleExtract = async () => {
    if (files.length === 0 || isExtracting) return;

    setGlobalError(null);
    setLastExportNotice(null);
    setIsExtracting(true);

    setFiles((prev) =>
      prev.map((item) => ({
        ...item,
        status: 'processing',
        message: undefined,
        warnings: undefined,
      }))
    );

    const formData = new FormData();
    for (const item of files) {
      formData.append('files', item.file, item.file.name);
    }

    try {
      const response = await fetch('/api/extract', {
        method: 'POST',
        body: formData,
      });

      const payload = (await response.json().catch(() => null)) as
        | (ExtractApiResponse & { error?: string })
        | null;

      if (!response.ok || !payload || !Array.isArray(payload.results)) {
        const message =
          payload?.error || 'Unable to process the uploaded files. Please try again.';
        setGlobalError(message);
        setFiles((prev) =>
          prev.map((item) => ({
            ...item,
            status: 'error',
            message,
          }))
        );
        return;
      }

      const newlyExtracted: TransactionRecord[] = [];
      const updatedFiles = files.map((item, idx) => {
        const res = payload.results[idx];
        if (!res) {
          return {
            ...item,
            status: 'error' as const,
            message: 'No result returned for this file.',
          };
        }

        for (const tx of res.transactions) {
          newlyExtracted.push({
            id: makeId('tx'),
            date: tx.date,
            description: tx.description,
            amount: tx.amount,
            type: tx.type,
            category: tx.category,
            notes: tx.notes,
            confidence: tx.confidence,
            confidenceReason: tx.confidenceReason,
            sourceFile: res.fileName,
          });
        }

        return {
          ...item,
          status: res.status,
          extractedCount: res.transactions.length,
          quality: res.quality,
          warnings: res.warnings,
          message: res.errorMessage,
        };
      });

      setFiles(updatedFiles);

      // Replace auto-extracted rows for re-processed files while keeping manual rows
      const processedNames = new Set(updatedFiles.map((f) => f.file.name));
      setTransactions((prev) => {
        const kept = prev.filter((tx) => tx.isManual || !processedNames.has(tx.sourceFile));
        return markDuplicates([...kept, ...newlyExtracted]);
      });

      if (newlyExtracted.length > 0) {
        const el = document.getElementById('transactions');
        el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } catch {
      const message =
        'Network error while connecting to the extraction service. Please check your connection and try again.';
      setGlobalError(message);
      setFiles((prev) =>
        prev.map((item) => ({
          ...item,
          status: 'error',
          message,
        }))
      );
    } finally {
      setIsExtracting(false);
    }
  };

  const handleUpdateTransaction = (id: string, patch: Partial<TransactionRecord>) => {
    setTransactions((prev) =>
      markDuplicates(prev.map((tx) => (tx.id === id ? { ...tx, ...patch } : tx)))
    );
  };

  const handleDeleteTransaction = (id: string) => {
    setTransactions((prev) => markDuplicates(prev.filter((tx) => tx.id !== id)));
  };

  const handleAddManualTransaction = () => {
    const newTx: TransactionRecord = {
      id: makeId('manual'),
      date: '',
      description: '',
      amount: null,
      type: 'debit',
      category: 'Others',
      notes: '',
      confidence: 'high',
      sourceFile: 'Manual entry',
      isManual: true,
    };
    setTransactions((prev) => markDuplicates([newTx, ...prev]));
  };

  const handleDownloadCsv = () => {
    if (transactions.length === 0) return;
    const csv = buildTransactionsCsv(transactions);
    triggerCsvDownload(csv);
    setLastExportNotice(`Exported ${transactions.length} transaction${transactions.length === 1 ? '' : 's'} to CSV.`);
    window.setTimeout(() => setLastExportNotice(null), 4000);
  };

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col">
      {/* Top Bar Contract: 1-line brand, concise single-line nav links, 1 primary action */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-8 px-6">
          <a
            href="#top"
            className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Bank Statement AI Analyzer
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a
              href="#upload"
              className="hover:text-blue-600 transition-colors whitespace-nowrap shrink-0"
            >
              Upload
            </a>
            <a
              href="#summary"
              className="hover:text-blue-600 transition-colors whitespace-nowrap shrink-0"
            >
              Summary
            </a>
            <a
              href="#transactions"
              className="hover:text-blue-600 transition-colors whitespace-nowrap shrink-0"
            >
              Transactions
            </a>
          </nav>

          <button
            type="button"
            onClick={handleDownloadCsv}
            disabled={transactions.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download CSV
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main id="top" className="mx-auto w-full max-w-[1280px] flex-1 px-6 py-10 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="text-3xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
              Bank Statement AI Analyzer
            </h1>
            <p className="mt-2 text-base text-slate-600">
              Convert your bank statements into structured transaction data using AI.
            </p>
          </div>
          {lastExportNotice && (
            <p role="status" className="text-sm font-medium text-emerald-700 whitespace-nowrap shrink-0">
              {lastExportNotice}
            </p>
          )}
        </div>

        <UploadSection
          files={files}
          isExtracting={isExtracting}
          globalError={globalError}
          onAddFiles={handleAddFiles}
          onRemoveFile={handleRemoveFile}
          onClearFiles={handleClearFiles}
          onExtract={handleExtract}
          onDismissError={() => setGlobalError(null)}
        />

        <SummaryCards
          totalTransactions={summary.totalTransactions}
          totalCredits={summary.totalCredits}
          totalDebits={summary.totalDebits}
          creditCount={summary.creditCount}
          debitCount={summary.debitCount}
          netFlow={summary.netFlow}
          lowConfidenceCount={summary.lowConfidenceCount}
          duplicateCount={summary.duplicateCount}
        />

        <TransactionTable
          transactions={transactions}
          isExtracting={isExtracting}
          onUpdate={handleUpdateTransaction}
          onDelete={handleDeleteTransaction}
          onAddManual={handleAddManualTransaction}
          onDownloadCsv={handleDownloadCsv}
        />
      </main>

      <footer className="mt-12 border-t border-slate-200 bg-slate-50/50">
        <div className="mx-auto flex max-w-[1280px] flex-col sm:flex-row items-center justify-between gap-2 px-6 py-5 text-xs text-slate-500">
          <span>Bank Statement AI Analyzer</span>
          <span>Personal details such as account numbers, IFSC codes, and addresses are excluded during extraction.</span>
        </div>
      </footer>
    </div>
  );
}
