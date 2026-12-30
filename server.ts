import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { GoogleGenAI } from '@google/genai';

const PORT = Number(process.env.PORT) || 3000;
const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB per file
const MAX_FILES_PER_REQUEST = 10;

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.png', '.jpg', '.jpeg']);
const ALLOWED_MIME_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg']);

const VALID_CATEGORIES = [
  'Food',
  'Shopping',
  'Salary',
  'Transportation',
  'Bills & Utilities',
  'Healthcare',
  'Entertainment',
  'Bank Transfer',
  'ATM Withdrawal',
  'Investment',
  'Others',
] as const;

type TransactionCategory = (typeof VALID_CATEGORIES)[number];
type TransactionType = 'credit' | 'debit' | 'unknown';
type ConfidenceLevel = 'high' | 'medium' | 'low';
type StatementQuality = 'clear' | 'partial' | 'unreadable';

interface NormalizedTransaction {
  date: string;
  description: string;
  amount: number | null;
  type: TransactionType;
  category: TransactionCategory;
  notes: string;
  confidence: ConfidenceLevel;
  confidenceReason?: string;
}

interface FileExtractionResult {
  fileName: string;
  status: 'extracted' | 'warning' | 'error';
  quality: StatementQuality;
  warnings: string[];
  errorMessage?: string;
  transactions: NormalizedTransaction[];
}

interface RawGeminiTransaction {
  date?: unknown;
  description?: unknown;
  amount?: unknown;
  type?: unknown;
  category?: unknown;
  notes?: unknown;
  confidence?: unknown;
  confidenceReason?: unknown;
}

interface RawGeminiPayload {
  statementQuality?: unknown;
  warnings?: unknown;
  transactions?: unknown;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: MAX_FILES_PER_REQUEST,
  },
});

function detectMimeFromMagicBytes(buffer: Buffer): 'application/pdf' | 'image/png' | 'image/jpeg' | null {
  if (buffer.length < 8) {
    return null;
  }
  // PDF: %PDF-
  if (buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46) {
    return 'application/pdf';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  return null;
}

function sanitizeFileName(name: string): string {
  const base = path.basename(name || 'statement');
  return base.replace(/[\r\n\t<>:"/\\|?*]+/g, '_').slice(0, 120);
}

/**
 * Defensively scrubs obvious sensitive personal details (IFSC codes, labeled account
 * numbers, PAN, Aadhaar, card numbers) while keeping merchant names and UPI/UTR references.
 */
function redactSensitivePii(value: string): string {
  return value
    .replace(/\bIFSC[:\s-]*[A-Z]{4}0[A-Z0-9]{6}\b/gi, '')
    .replace(/\b[A-Z]{4}0[A-Z0-9]{6}\b/g, (match) => (match.length === 11 ? '' : match))
    .replace(/\b(?:a\/c|acct|account)\s*(?:no\.?|number|#)?[:\s-]*[xX*]*\d{6,18}\b/gi, '')
    .replace(/\bPAN[:\s-]*[A-Z]{5}\d{4}[A-Z]\b/gi, '')
    .replace(/\b(?:aadhaar|aadhar)[:\s-]*\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function cleanText(value: unknown, fallback = 'Not available'): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  const scrubbed = redactSensitivePii(value.replace(/[\r\n\t]+/g, ' ').trim());
  if (!scrubbed) {
    return fallback;
  }
  return scrubbed.slice(0, 500);
}

function normalizeCategory(value: unknown): TransactionCategory {
  if (typeof value !== 'string') {
    return 'Others';
  }
  const normalized = value.trim().toLowerCase();
  for (const cat of VALID_CATEGORIES) {
    if (cat.toLowerCase() === normalized) {
      return cat;
    }
  }
  if (normalized.includes('food') || normalized.includes('dining') || normalized.includes('grocer')) {
    return 'Food';
  }
  if (normalized.includes('shop') || normalized.includes('retail') || normalized.includes('ecommerce')) {
    return 'Shopping';
  }
  if (normalized.includes('salary') || normalized.includes('payroll') || normalized.includes('income')) {
    return 'Salary';
  }
  if (normalized.includes('transport') || normalized.includes('travel') || normalized.includes('fuel') || normalized.includes('cab')) {
    return 'Transportation';
  }
  if (normalized.includes('bill') || normalized.includes('utilit') || normalized.includes('recharge') || normalized.includes('rent')) {
    return 'Bills & Utilities';
  }
  if (normalized.includes('health') || normalized.includes('medical') || normalized.includes('pharmacy')) {
    return 'Healthcare';
  }
  if (normalized.includes('entertain') || normalized.includes('movie') || normalized.includes('stream')) {
    return 'Entertainment';
  }
  if (normalized.includes('atm') || normalized.includes('cash')) {
    return 'ATM Withdrawal';
  }
  if (normalized.includes('invest') || normalized.includes('mutual') || normalized.includes('sip') || normalized.includes('stock')) {
    return 'Investment';
  }
  if (normalized.includes('transfer') || normalized.includes('neft') || normalized.includes('rtgs') || normalized.includes('imps')) {
    return 'Bank Transfer';
  }
  return 'Others';
}

function normalizeAmount(rawAmount: unknown, type: TransactionType): number | null {
  if (typeof rawAmount === 'number') {
    if (!Number.isFinite(rawAmount)) return null;
    if (type === 'debit' && rawAmount > 0) return -Math.abs(rawAmount);
    if (type === 'credit' && rawAmount < 0) return Math.abs(rawAmount);
    return Number(rawAmount.toFixed(2));
  }
  if (typeof rawAmount !== 'string') {
    return null;
  }
  const trimmed = rawAmount.trim();
  if (!trimmed || trimmed.toLowerCase() === 'not available' || trimmed.toLowerCase() === 'n/a') {
    return null;
  }
  const isParenNegative = /^\(.*\)$/.test(trimmed);
  const cleaned = trimmed
    .replace(/[₹$,\s]/g, '')
    .replace(/\b(?:INR|Rs\.?|DR|CR)\b/gi, '')
    .replace(/[()]/g, '');

  if (!cleaned || !/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
    return null;
  }
  let parsed = Number.parseFloat(cleaned);
  if (!Number.isFinite(parsed)) {
    return null;
  }
  if (isParenNegative && parsed > 0) {
    parsed = -parsed;
  }
  const hasDrMarker = /\bdr\b/i.test(trimmed);
  const hasCrMarker = /\bcr\b/i.test(trimmed);

  if (type === 'debit' || hasDrMarker) {
    parsed = -Math.abs(parsed);
  } else if (type === 'credit' || hasCrMarker) {
    parsed = Math.abs(parsed);
  }

  return Number(parsed.toFixed(2));
}

function normalizeType(rawType: unknown, rawAmount: unknown): TransactionType {
  if (typeof rawType === 'string') {
    const t = rawType.trim().toLowerCase();
    if (t === 'credit' || t === 'cr') return 'credit';
    if (t === 'debit' || t === 'dr') return 'debit';
  }
  if (typeof rawAmount === 'string') {
    if (/\bdr\b/i.test(rawAmount) || rawAmount.trim().startsWith('-') || /^\(.*\)$/.test(rawAmount.trim())) {
      return 'debit';
    }
    if (/\bcr\b/i.test(rawAmount)) {
      return 'credit';
    }
  }
  if (typeof rawAmount === 'number' && Number.isFinite(rawAmount)) {
    if (rawAmount < 0) return 'debit';
    if (rawAmount > 0) return 'credit';
  }
  return 'unknown';
}

function normalizeConfidence(raw: unknown): ConfidenceLevel {
  if (typeof raw === 'string') {
    const c = raw.trim().toLowerCase();
    if (c === 'high' || c === 'medium' || c === 'low') {
      return c;
    }
  }
  return 'medium';
}

function normalizeQuality(raw: unknown): StatementQuality {
  if (typeof raw === 'string') {
    const q = raw.trim().toLowerCase();
    if (q === 'clear' || q === 'partial' || q === 'unreadable') {
      return q;
    }
  }
  return 'clear';
}

function getHttpStatus(err: unknown): number | undefined {
  if (err && typeof err === 'object') {
    const maybeErr = err as { status?: unknown; code?: unknown; response?: { status?: unknown } };
    if (typeof maybeErr.status === 'number') return maybeErr.status;
    if (typeof maybeErr.response?.status === 'number') return maybeErr.response.status;
    if (typeof maybeErr.code === 'number') return maybeErr.code;
  }
  return undefined;
}

function formatGeminiError(err: unknown): string {
  const status = getHttpStatus(err);
  const message = err instanceof Error ? err.message : String(err);

  if (status === 401 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(message)) {
    return 'Unable to authenticate with the AI service. Please check your GEMINI_API_KEY in Settings > Secrets.';
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(message)) {
    return 'Rate limit or quota reached while processing this document. Please wait a moment and try again.';
  }
  if (/password|encrypted/i.test(message)) {
    return 'This document appears to be password-protected or encrypted and cannot be read.';
  }
  return 'Failed to extract transactions from this document. Please ensure the file is clear and uncorrupted.';
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const EXTRACTION_SYSTEM_INSTRUCTION = `You are a high-precision financial document OCR and bank statement transaction extraction engine.
Your job is to accurately read uploaded Indian bank statements (PDF or image) and extract every visible transaction row into structured JSON.

Strict rules:
1. Extract ONLY actual transaction rows. Do NOT include opening balance, closing balance, summary totals, column headers, bank marketing text, or page footers as transactions.
2. NEVER invent, guess, or fabricate missing transaction details. If a date, description, amount, or notes field cannot be read clearly, set it to "Not available" (or "" for amount).
3. Preserve the original transaction date format exactly as printed on the statement (e.g., "12/04/2026" or "12 Apr 2026").
4. Carefully distinguish debit vs credit columns (Withdrawal/Dr/Debit vs Deposit/Cr/Credit) and NEVER confuse them:
   - Debits (money going out, withdrawals, purchases, fees, ATM cash, outgoing UPI/IMPS/NEFT) MUST have type "debit" and a NEGATIVE amount string (e.g. "-1250.00").
   - Credits (money coming in, salary, refunds, interest, incoming transfers) MUST have type "credit" and a POSITIVE amount string (e.g. "45000.00").
5. Extract amounts in INR as plain decimal strings without currency symbols or thousands separators (e.g. "-12450.50", "85000.00"). If unreadable, return "".
6. Automatically classify each transaction into EXACTLY one of these categories:
   "Food", "Shopping", "Salary", "Transportation", "Bills & Utilities", "Healthcare", "Entertainment", "Bank Transfer", "ATM Withdrawal", "Investment", "Others".
7. Privacy rule: NEVER extract bank account numbers, IFSC codes, customer names/addresses, phone numbers, email addresses, PAN, Aadhaar, or card numbers into Description or Notes.
8. In Notes, include helpful transaction metadata when present in the statement: merchant name, payment mode (UPI, NEFT, IMPS, RTGS, Card, ATM, NACH), transaction ID, or UPI/UTR reference number. Otherwise return "Not available".
9. Set confidence for each transaction:
   - "high": text and debit/credit columns are sharp and unambiguous.
   - "medium": slight blur/formatting ambiguity, minor OCR guesswork.
   - "low": blurry, cropped, smudged, overlapping text, ambiguous debit/credit column, or partially unreadable figures. Always include a concise confidenceReason when confidence is "low" or "medium".
10. Set statementQuality to:
   - "clear": crisp, fully readable bank statement.
   - "partial": some rows or pages are blurry, skewed, or cut off.
   - "unreadable": corrupted, extremely blurry, blank, or not a bank statement. Add clear explanation messages in warnings.`;

const EXTRACTION_SCHEMA = {
  type: 'object',
  properties: {
    statementQuality: {
      type: 'string',
      description: 'Overall document readability: "clear", "partial", or "unreadable".',
    },
    warnings: {
      type: 'array',
      items: { type: 'string' },
      description: 'Warnings about unreadable areas, missing columns, skew/blur, or non-statement content.',
    },
    transactions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          date: {
            type: 'string',
            description: 'Original transaction date as printed, or "Not available".',
          },
          description: {
            type: 'string',
            description: 'Clean transaction title/description without account numbers, IFSC, or addresses.',
          },
          amount: {
            type: 'string',
            description: 'Amount in INR as plain decimal string. Negative for debit, positive for credit. Empty string if unreadable.',
          },
          type: {
            type: 'string',
            description: '"debit", "credit", or "unknown".',
          },
          category: {
            type: 'string',
            description: 'One of: Food, Shopping, Salary, Transportation, Bills & Utilities, Healthcare, Entertainment, Bank Transfer, ATM Withdrawal, Investment, Others.',
          },
          notes: {
            type: 'string',
            description: 'Merchant name, payment mode, transaction ID, or UPI/UTR reference number. No personal info. "Not available" if none.',
          },
          confidence: {
            type: 'string',
            description: '"high", "medium", or "low".',
          },
          confidenceReason: {
            type: 'string',
            description: 'Brief explanation if confidence is low or medium.',
          },
        },
        required: ['date', 'description', 'amount', 'type', 'category', 'notes', 'confidence'],
      },
    },
  },
  required: ['statementQuality', 'warnings', 'transactions'],
};

async function extractFromSingleFile(
  ai: GoogleGenAI,
  file: Express.Multer.File
): Promise<FileExtractionResult> {
  const safeName = sanitizeFileName(file.originalname);
  const ext = path.extname(safeName).toLowerCase();

  if (!ALLOWED_EXTENSIONS.has(ext) && !ALLOWED_MIME_TYPES.has(file.mimetype)) {
    return {
      fileName: safeName,
      status: 'error',
      quality: 'unreadable',
      warnings: [],
      errorMessage: 'Unsupported file format. Please upload PDF, PNG, JPG, or JPEG files only.',
      transactions: [],
    };
  }

  if (!file.buffer || file.buffer.length < 16) {
    return {
      fileName: safeName,
      status: 'error',
      quality: 'unreadable',
      warnings: [],
      errorMessage: 'This file is empty or corrupted and cannot be processed.',
      transactions: [],
    };
  }

  const verifiedMime = detectMimeFromMagicBytes(file.buffer);
  if (!verifiedMime) {
    return {
      fileName: safeName,
      status: 'error',
      quality: 'unreadable',
      warnings: [],
      errorMessage: 'File contents do not match a valid PDF, PNG, or JPEG document. The file may be corrupted or renamed.',
      transactions: [],
    };
  }

  const base64Data = file.buffer.toString('base64');
  const contentBlock =
    verifiedMime === 'application/pdf'
      ? {
          type: 'document' as const,
          mime_type: 'application/pdf',
          data: base64Data,
        }
      : {
          type: 'image' as const,
          mime_type: verifiedMime,
          data: base64Data,
        };

  let lastError: unknown;
  for (let attempt = 0; attempt <= 2; attempt += 1) {
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: EXTRACTION_SYSTEM_INSTRUCTION,
        input: [
          contentBlock,
          {
            type: 'text',
            text: `Extract all bank transactions from this statement (${safeName}) in order of appearance. Carefully check debit vs credit columns and keep INR signs consistent (negative for debit, positive for credit). Exclude account numbers, IFSC codes, and customer addresses. Return strictly the requested JSON structure.`,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: EXTRACTION_SCHEMA,
        },
        store: false,
      });

      const rawText = (interaction.output_text ?? '').trim();
      if (!rawText) {
        throw new Error('Empty response received from AI extraction service.');
      }

      const jsonText = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
      const parsed = JSON.parse(jsonText) as RawGeminiPayload;

      const quality = normalizeQuality(parsed.statementQuality);
      const warnings = Array.isArray(parsed.warnings)
        ? parsed.warnings
            .filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
            .map((w) => redactSensitivePii(w.trim()).slice(0, 300))
        : [];

      const rawTransactions = Array.isArray(parsed.transactions)
        ? (parsed.transactions as RawGeminiTransaction[])
        : [];

      const transactions: NormalizedTransaction[] = rawTransactions
        .filter((tx) => tx && typeof tx === 'object')
        .map((tx) => {
          const type = normalizeType(tx.type, tx.amount);
          const amount = normalizeAmount(tx.amount, type);
          const resolvedType: TransactionType =
            type !== 'unknown'
              ? type
              : amount === null
                ? 'unknown'
                : amount < 0
                  ? 'debit'
                  : 'credit';

          let confidence = normalizeConfidence(tx.confidence);
          let confidenceReason =
            typeof tx.confidenceReason === 'string' && tx.confidenceReason.trim()
              ? tx.confidenceReason.trim().slice(0, 200)
              : undefined;

          const date = cleanText(tx.date, 'Not available');
          const description = cleanText(tx.description, 'Not available');
          const notes = cleanText(tx.notes, 'Not available');

          if (date === 'Not available' || amount === null || description === 'Not available') {
            confidence = 'low';
            if (!confidenceReason) {
              confidenceReason = 'One or more required fields could not be read clearly.';
            }
          }

          return {
            date,
            description,
            amount,
            type: resolvedType,
            category: normalizeCategory(tx.category),
            notes,
            confidence,
            confidenceReason,
          };
        });

      const hasLowConfidence = transactions.some((t) => t.confidence === 'low');
      if (quality === 'unreadable' && transactions.length === 0) {
        return {
          fileName: safeName,
          status: 'warning',
          quality: 'unreadable',
          warnings:
            warnings.length > 0
              ? warnings
              : ['The uploaded document appears unreadable or does not contain recognizable bank statement transactions.'],
          transactions: [],
        };
      }

      if (transactions.length === 0) {
        return {
          fileName: safeName,
          status: 'warning',
          quality: quality === 'clear' ? 'partial' : quality,
          warnings:
            warnings.length > 0
              ? warnings
              : ['No individual transactions were found in this document. Please check that the statement pages are clear and readable.'],
          transactions: [],
        };
      }

      const finalStatus = quality !== 'clear' || warnings.length > 0 || hasLowConfidence ? 'warning' : 'extracted';

      return {
        fileName: safeName,
        status: finalStatus,
        quality,
        warnings,
        transactions,
      };
    } catch (err) {
      lastError = err;
      const status = getHttpStatus(err);
      const isRetryable = status === 429 || (typeof status === 'number' && status >= 500);
      if (isRetryable && attempt < 2) {
        await sleep(800 * Math.pow(2, attempt));
        continue;
      }
      break;
    }
  }

  return {
    fileName: safeName,
    status: 'error',
    quality: 'unreadable',
    warnings: [],
    errorMessage: formatGeminiError(lastError),
    transactions: [],
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/extract', upload.array('files', MAX_FILES_PER_REQUEST), async (req: Request, res: Response) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'Gemini API key is not configured. Please set GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const files = Array.isArray(req.files) ? (req.files as Express.Multer.File[]) : [];
    if (files.length === 0) {
      res.status(400).json({
        error: 'Please upload at least one bank statement file (PDF, PNG, JPG, or JPEG).',
      });
      return;
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const results: FileExtractionResult[] = [];
    for (const file of files) {
      const result = await extractFromSingleFile(ai, file);
      results.push(result);
    }

    res.json({ results });
  });

  // Upload and API error handler
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'Each uploaded file must be 15 MB or smaller.' });
        return;
      }
      if (err.code === 'LIMIT_FILE_COUNT') {
        res.status(400).json({ error: `You can upload up to ${MAX_FILES_PER_REQUEST} files at once.` });
        return;
      }
      res.status(400).json({ error: 'File upload error. Please try uploading valid PDF, PNG, or JPG files.' });
      return;
    }
    if (err) {
      res.status(500).json({ error: 'Unexpected server error while processing your request.' });
      return;
    }
    next();
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve('dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (req: Request, res: Response) => {
        if (req.path.startsWith('/api/')) {
          res.status(404).json({ error: 'Not found' });
          return;
        }
        res.sendFile(indexHtmlPath);
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Bank Statement AI Analyzer running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
