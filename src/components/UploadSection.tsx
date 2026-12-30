import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileImage,
  FileText,
  Loader2,
  UploadCloud,
  X,
} from 'lucide-react';
import type { UploadedFileItem } from '../types/transaction';
import { formatFileSize } from '../utils/transactions';

interface UploadSectionProps {
  files: UploadedFileItem[];
  isExtracting: boolean;
  globalError: string | null;
  onAddFiles: (incoming: FileList | File[]) => void;
  onRemoveFile: (id: string) => void;
  onClearFiles: () => void;
  onExtract: () => void;
  onDismissError: () => void;
}

const ACCEPTED_MIME_TYPES = 'application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg';

function getFileExtensionLabel(name: string): string {
  const parts = name.split('.');
  const ext = parts.length > 1 ? parts[parts.length - 1].toUpperCase() : 'FILE';
  return ext;
}

export function UploadSection({
  files,
  isExtracting,
  globalError,
  onAddFiles,
  onRemoveFile,
  onClearFiles,
  onExtract,
  onDismissError,
}: UploadSectionProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onAddFiles(e.dataTransfer.files);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onAddFiles(e.target.files);
      e.target.value = '';
    }
  };

  const triggerFilePicker = () => {
    if (!isExtracting) {
      inputRef.current?.click();
    }
  };

  const readyOrRetryCount = files.filter((f) => f.status !== 'processing').length;

  return (
    <section id="upload" className="scroll-mt-20">
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-5">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Upload Bank Statements</h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Supports multiple PDF, PNG, JPG, and JPEG files up to 15 MB each.
            </p>
          </div>
          {files.length > 0 && (
            <button
              type="button"
              onClick={onClearFiles}
              disabled={isExtracting}
              className="text-sm text-slate-500 hover:text-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              Clear files
            </button>
          )}
        </div>

        {/* Dropzone */}
        <div
          role="button"
          tabIndex={0}
          aria-label="Upload bank statements by dropping files here or pressing Enter to browse"
          onClick={triggerFilePicker}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              triggerFilePicker();
            }
          }}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`relative flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-10 text-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 ${
            isDragging
              ? 'border-blue-600 bg-blue-50/60'
              : 'border-slate-300 bg-slate-50/50 hover:border-blue-400 hover:bg-blue-50/30'
          } ${isExtracting ? 'pointer-events-none opacity-60' : ''}`}
        >
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPTED_MIME_TYPES}
            multiple
            onChange={handleFileChange}
            className="hidden"
          />

          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-purple-600 text-white shadow-sm">
            <UploadCloud className="h-6 w-6" aria-hidden="true" />
          </div>

          <p className="text-sm font-medium text-slate-900">
            Drag and drop your bank statements here, or{' '}
            <span className="text-blue-600 underline underline-offset-2">browse files</span>
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            PDF, PNG, JPG, JPEG · Multi-file upload supported
          </p>
        </div>

        {/* Global Error */}
        {globalError && (
          <div
            role="alert"
            className="mt-4 flex items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0 text-rose-600" aria-hidden="true" />
              <span>{globalError}</span>
            </div>
            <button
              type="button"
              onClick={onDismissError}
              aria-label="Dismiss error message"
              className="text-rose-500 hover:text-rose-800 shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Uploaded File List */}
        {files.length > 0 && (
          <div className="mt-5">
            <div className="divide-y divide-slate-200 border-t border-b border-slate-200">
              {files.map((item) => {
                const isPdf =
                  item.file.type === 'application/pdf' ||
                  item.file.name.toLowerCase().endsWith('.pdf');
                const FileIcon = isPdf ? FileText : FileImage;

                return (
                  <div key={item.id} className="py-3 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <FileIcon
                          className={`h-4 w-4 shrink-0 ${
                            isPdf ? 'text-purple-600' : 'text-blue-600'
                          }`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 truncate">
                            {item.file.name}
                          </p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {getFileExtensionLabel(item.file.name)} · {formatFileSize(item.file.size)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        {item.status === 'ready' && (
                          <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
                            Ready
                          </span>
                        )}
                        {item.status === 'processing' && (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 whitespace-nowrap">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            Processing
                          </span>
                        )}
                        {item.status === 'extracted' && (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap tabular-nums">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            {item.extractedCount ?? 0} extracted
                          </span>
                        )}
                        {item.status === 'warning' && (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap tabular-nums">
                            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                            {item.extractedCount
                              ? `${item.extractedCount} extracted · Review`
                              : 'Warning'}
                          </span>
                        )}
                        {item.status === 'error' && (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 whitespace-nowrap">
                            <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            Error
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => onRemoveFile(item.id)}
                          disabled={isExtracting}
                          aria-label={`Remove ${item.file.name}`}
                          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors disabled:opacity-40"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {item.message && (
                      <p
                        className={`pl-7 text-xs ${
                          item.status === 'error' ? 'text-rose-700' : 'text-amber-700'
                        }`}
                      >
                        {item.message}
                      </p>
                    )}

                    {item.warnings && item.warnings.length > 0 && (
                      <div className="pl-7 space-y-1">
                        {item.warnings.map((warning, idx) => (
                          <p key={idx} className="text-xs text-amber-700">
                            {warning}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Action bar */}
            <div className="mt-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="text-xs text-slate-500">
                {isExtracting
                  ? 'Running OCR and extracting transactions with AI. This may take a few seconds per page.'
                  : `${files.length} file${files.length === 1 ? '' : 's'} queued · Account numbers, IFSC codes, and addresses are excluded.`}
              </div>

              <button
                type="button"
                onClick={onExtract}
                disabled={isExtracting || readyOrRetryCount === 0}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
              >
                {isExtracting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Extracting...
                  </>
                ) : (
                  'Extract Transactions'
                )}
              </button>
            </div>
          </div>
        )}

        {/* Extraction Processing Progress Indicator */}
        {isExtracting && (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 overflow-hidden rounded-full bg-slate-100 h-1.5"
          >
            <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-blue-600 via-purple-600 to-blue-600 animate-pulse" />
          </div>
        )}

        {files.length === 0 && (
          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={onExtract}
              disabled
              className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white opacity-40 cursor-not-allowed whitespace-nowrap shrink-0"
            >
              Extract Transactions
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
