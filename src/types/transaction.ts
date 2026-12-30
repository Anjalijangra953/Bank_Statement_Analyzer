export const TRANSACTION_CATEGORIES = [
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

export type TransactionCategory = (typeof TRANSACTION_CATEGORIES)[number];

export type TransactionType = 'credit' | 'debit' | 'unknown';

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export type StatementQuality = 'clear' | 'partial' | 'unreadable';

export interface TransactionRecord {
  id: string;
  date: string;
  description: string;
  amount: number | null;
  type: TransactionType;
  category: TransactionCategory;
  notes: string;
  confidence: ConfidenceLevel;
  confidenceReason?: string;
  sourceFile: string;
  isManual?: boolean;
  isDuplicate?: boolean;
  duplicateOfId?: string;
  duplicateReason?: string;
}

export interface UploadedFileItem {
  id: string;
  file: File;
  status: 'ready' | 'processing' | 'extracted' | 'warning' | 'error';
  message?: string;
  extractedCount?: number;
  quality?: StatementQuality;
  warnings?: string[];
}

export interface FileExtractionResult {
  fileName: string;
  status: 'extracted' | 'warning' | 'error';
  quality: StatementQuality;
  warnings: string[];
  errorMessage?: string;
  transactions: Array<{
    date: string;
    description: string;
    amount: number | null;
    type: TransactionType;
    category: TransactionCategory;
    notes: string;
    confidence: ConfidenceLevel;
    confidenceReason?: string;
  }>;
}

export interface ExtractApiResponse {
  results: FileExtractionResult[];
}
