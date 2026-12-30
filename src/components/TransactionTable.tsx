import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  Download,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  TRANSACTION_CATEGORIES,
  type TransactionCategory,
  type TransactionRecord,
} from '../types/transaction';
import { formatINR } from '../utils/transactions';

type QuickFilter = 'all' | 'credit' | 'debit' | 'low' | 'duplicate';

interface TransactionTableProps {
  transactions: TransactionRecord[];
  isExtracting: boolean;
  onUpdate: (id: string, patch: Partial<TransactionRecord>) => void;
  onDelete: (id: string) => void;
  onAddManual: () => void;
  onDownloadCsv: () => void;
}

interface AmountCellProps {
  record: TransactionRecord;
  onChange: (nextAmount: number | null, nextType: 'credit' | 'debit' | 'unknown') => void;
}

function AmountCell({ record, onChange }: AmountCellProps) {
  const [isFocused, setIsFocused] = useState(false);
  const [draft, setDraft] = useState('');

  const isDebit = record.amount !== null ? record.amount < 0 : record.type === 'debit';
  const isCredit = record.amount !== null ? record.amount > 0 : record.type === 'credit';

  const handleFocus = () => {
    setIsFocused(true);
    setDraft(record.amount !== null ? Math.abs(record.amount).toFixed(2) : '');
  };

  const handleBlur = () => {
    setIsFocused(false);
    const cleaned = draft.replace(/[₹,\s]/g, '').trim();
    if (!cleaned) {
      onChange(null, record.type);
      return;
    }
    const parsed = Number.parseFloat(cleaned);
    if (!Number.isFinite(parsed)) {
      return;
    }
    const abs = Math.abs(parsed);
    if (cleaned.startsWith('-') || isDebit) {
      onChange(Number((-abs).toFixed(2)), 'debit');
    } else {
      onChange(Number(abs.toFixed(2)), 'credit');
    }
  };

  const toggleSign = () => {
    if (record.amount === null || record.amount === 0) {
      const nextType = isDebit ? 'credit' : 'debit';
      onChange(record.amount, nextType);
      return;
    }
    if (record.amount < 0) {
      onChange(Math.abs(record.amount), 'credit');
    } else {
      onChange(-Math.abs(record.amount), 'debit');
    }
  };

  const colorClass = isDebit
    ? 'text-rose-700'
    : isCredit
      ? 'text-emerald-700'
      : 'text-slate-500';

  return (
    <div className="flex items-center justify-end gap-1.5">
      <button
        type="button"
        onClick={toggleSign}
        title={isDebit ? 'Debit (click to switch to Credit)' : 'Credit (click to switch to Debit)'}
        aria-label={isDebit ? 'Debit transaction, click to mark as credit' : 'Credit transaction, click to mark as debit'}
        className={`rounded px-1.5 py-0.5 text-xs font-mono font-medium transition-colors whitespace-nowrap shrink-0 border ${
          isDebit
            ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
            : isCredit
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
        }`}
      >
        {isDebit ? 'Dr' : isCredit ? 'Cr' : '?'}
      </button>

      <input
        type="text"
        inputMode="decimal"
        aria-label="Amount in INR"
        value={isFocused ? draft : formatINR(record.amount)}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onChange={(e) => setDraft(e.target.value)}
        placeholder="0.00"
        className={`w-32 rounded-md border border-transparent bg-transparent px-2 py-1 text-right font-mono text-sm font-medium tabular-nums focus:border-blue-500 focus:bg-white focus:outline-none hover:border-slate-200 ${colorClass}`}
      />
    </div>
  );
}

export function TransactionTable({
  transactions,
  isExtracting,
  onUpdate,
  onDelete,
  onAddManual,
  onDownloadCsv,
}: TransactionTableProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');

  const counts = useMemo(() => {
    let credits = 0;
    let debits = 0;
    let low = 0;
    let duplicates = 0;
    for (const tx of transactions) {
      if (tx.amount !== null && tx.amount > 0) credits += 1;
      else if (tx.amount !== null && tx.amount < 0) debits += 1;
      if (tx.confidence === 'low') low += 1;
      if (tx.isDuplicate) duplicates += 1;
    }
    return { credits, debits, low, duplicates };
  }, [transactions]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (categoryFilter !== 'All' && tx.category !== categoryFilter) {
        return false;
      }
      if (quickFilter === 'credit' && !(tx.amount !== null && tx.amount > 0)) {
        return false;
      }
      if (quickFilter === 'debit' && !(tx.amount !== null && tx.amount < 0)) {
        return false;
      }
      if (quickFilter === 'low' && tx.confidence !== 'low') {
        return false;
      }
      if (quickFilter === 'duplicate' && !tx.isDuplicate) {
        return false;
      }
      if (!q) return true;
      return (
        tx.date.toLowerCase().includes(q) ||
        tx.description.toLowerCase().includes(q) ||
        tx.category.toLowerCase().includes(q) ||
        tx.notes.toLowerCase().includes(q) ||
        (tx.amount !== null && tx.amount.toString().includes(q))
      );
    });
  }, [transactions, searchQuery, categoryFilter, quickFilter]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 || categoryFilter !== 'All' || quickFilter !== 'all';

  const resetFilters = () => {
    setSearchQuery('');
    setCategoryFilter('All');
    setQuickFilter('all');
  };

  const tabs: Array<{ id: QuickFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: transactions.length },
    { id: 'credit', label: 'Credits', count: counts.credits },
    { id: 'debit', label: 'Debits', count: counts.debits },
    { id: 'low', label: 'Needs Review', count: counts.low },
    { id: 'duplicate', label: 'Duplicates', count: counts.duplicates },
  ];

  const handleAddClick = () => {
    if (hasActiveFilters) {
      resetFilters();
    }
    onAddManual();
  };

  return (
    <section id="transactions" className="scroll-mt-20">
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Table Header & Controls */}
        <div className="px-6 py-5 border-b border-slate-200 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Extracted Transactions</h2>
              <p className="text-sm text-slate-500 mt-0.5 tabular-nums">
                {transactions.length === 0
                  ? 'Upload a bank statement to extract structured rows, or add entries manually.'
                  : `${transactions.length} total transaction${transactions.length === 1 ? '' : 's'} · Click any cell to edit directly`}
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleAddClick}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Transaction
              </button>

              <button
                type="button"
                onClick={onDownloadCsv}
                disabled={transactions.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Download CSV
              </button>
            </div>
          </div>

          {transactions.length > 0 && (
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              {/* Segmented Filter Tabs */}
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
                {tabs.map((tab) => {
                  const active = quickFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setQuickFilter(tab.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                        active
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label} ({tab.count})
                    </button>
                  );
                })}
              </div>

              {/* Search & Category Select */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search transactions..."
                    aria-label="Search transactions"
                    className="w-full sm:w-56 rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
                  />
                </div>

                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  aria-label="Filter by category"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
                >
                  <option value="All">All Categories</option>
                  {TRANSACTION_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </div>

        {/* Exact 5-column Transaction Table */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                <th className="py-3 pl-6 pr-3 w-[140px]">Date</th>
                <th className="py-3 px-3 min-w-[240px]">Description</th>
                <th className="py-3 px-3 text-right w-[195px]">Amount</th>
                <th className="py-3 px-3 w-[170px]">Category</th>
                <th className="py-3 pl-3 pr-6 min-w-[230px]">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {isExtracting && transactions.length === 0 && (
                <>
                  {[0, 1, 2, 3].map((row) => (
                    <tr key={row} className="animate-pulse">
                      <td className="py-3.5 pl-6 pr-3">
                        <div className="h-4 w-24 rounded bg-slate-200" />
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="h-4 w-56 rounded bg-slate-200" />
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="ml-auto h-4 w-28 rounded bg-slate-200" />
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="h-4 w-28 rounded bg-slate-200" />
                      </td>
                      <td className="py-3.5 pl-3 pr-6">
                        <div className="h-4 w-44 rounded bg-slate-200" />
                      </td>
                    </tr>
                  ))}
                </>
              )}

              {!isExtracting && transactions.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-6 py-16 text-center">
                    <p className="text-sm font-medium text-slate-900">
                      No transactions extracted yet
                    </p>
                    <p className="mt-1 text-sm text-slate-500">
                      Upload a PDF or image bank statement above and click Extract Transactions.
                    </p>
                    <button
                      type="button"
                      onClick={onAddManual}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      Add Transaction Manually
                    </button>
                  </td>
                </tr>
              )}

              {transactions.length > 0 && filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center">
                    <p className="text-sm font-medium text-slate-900">
                      No transactions match your current filters
                    </p>
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="mt-3 text-sm font-medium text-blue-600 hover:text-blue-700"
                    >
                      Reset filters
                    </button>
                  </td>
                </tr>
              )}

              {filtered.map((tx) => {
                const isLowConfidence = tx.confidence === 'low';
                const isDuplicate = Boolean(tx.isDuplicate);
                const rowBgClass = isLowConfidence
                  ? 'bg-amber-50/55 hover:bg-amber-50/85'
                  : isDuplicate
                    ? 'bg-purple-50/45 hover:bg-purple-50/75'
                    : 'bg-white hover:bg-slate-50/80';

                return (
                  <tr key={tx.id} className={`align-top transition-colors ${rowBgClass}`}>
                    <td className="py-2.5 pl-6 pr-3">
                      <input
                        type="text"
                        aria-label="Transaction date"
                        value={tx.date}
                        onChange={(e) => onUpdate(tx.id, { date: e.target.value })}
                        placeholder="DD/MM/YYYY"
                        className="w-full rounded-md border border-transparent bg-transparent px-2 py-1 font-mono text-xs text-slate-700 tabular-nums focus:border-blue-500 focus:bg-white focus:outline-none hover:border-slate-200"
                      />
                    </td>

                    <td className="py-2.5 px-3">
                      <input
                        type="text"
                        aria-label="Transaction description"
                        value={tx.description}
                        onChange={(e) => onUpdate(tx.id, { description: e.target.value })}
                        placeholder="Transaction description"
                        className="w-full rounded-md border border-transparent bg-transparent px-2 py-1 text-sm font-medium text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none hover:border-slate-200"
                      />
                      {(isLowConfidence || isDuplicate) && (
                        <div className="mt-1 px-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                          {isLowConfidence && (
                            <span className="inline-flex items-center gap-1 text-amber-800">
                              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                              Low confidence{tx.confidenceReason ? `: ${tx.confidenceReason}` : ' · Verify manually'}
                            </span>
                          )}
                          {isDuplicate && (
                            <span className="inline-flex items-center gap-1 text-purple-800">
                              <Copy className="h-3 w-3 shrink-0" aria-hidden="true" />
                              Possible duplicate{tx.duplicateReason ? ` · ${tx.duplicateReason}` : ''}
                            </span>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="py-2.5 px-3 text-right">
                      <AmountCell
                        record={tx}
                        onChange={(nextAmount, nextType) =>
                          onUpdate(tx.id, {
                            amount: nextAmount,
                            type: nextType,
                            confidence: tx.confidence === 'low' && nextAmount !== null ? 'medium' : tx.confidence,
                          })
                        }
                      />
                    </td>

                    <td className="py-2.5 px-3">
                      <select
                        aria-label="Transaction category"
                        value={tx.category}
                        onChange={(e) =>
                          onUpdate(tx.id, { category: e.target.value as TransactionCategory })
                        }
                        className="w-full rounded-md border border-transparent bg-transparent px-2 py-1 text-sm text-slate-700 focus:border-blue-500 focus:bg-white focus:outline-none hover:border-slate-200"
                      >
                        {TRANSACTION_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="py-2.5 pl-3 pr-6">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          aria-label="Transaction notes"
                          value={tx.notes}
                          onChange={(e) => onUpdate(tx.id, { notes: e.target.value })}
                          placeholder="Not available"
                          className="w-full rounded-md border border-transparent bg-transparent px-2 py-1 text-xs text-slate-600 focus:border-blue-500 focus:bg-white focus:outline-none hover:border-slate-200"
                        />
                        <button
                          type="button"
                          onClick={() => onDelete(tx.id)}
                          aria-label={`Delete transaction ${tx.description || ''}`}
                          title="Delete row"
                          className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 transition-colors shrink-0"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Footer row */}
        {transactions.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-6 py-3.5 border-t border-slate-200 bg-slate-50/50 text-xs text-slate-500 tabular-nums">
            <span>
              Showing {filtered.length} of {transactions.length} transaction
              {transactions.length === 1 ? '' : 's'}
              {hasActiveFilters ? ' (filtered view — CSV export includes all rows)' : ''}
            </span>
            <span>Amounts displayed in INR (₹) · Negative values represent debits</span>
          </div>
        )}
      </div>
    </section>
  );
}
