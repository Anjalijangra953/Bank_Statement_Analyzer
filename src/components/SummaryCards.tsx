import { formatINR } from '../utils/transactions';

interface SummaryCardsProps {
  totalTransactions: number;
  totalCredits: number;
  totalDebits: number;
  creditCount: number;
  debitCount: number;
  netFlow: number;
  lowConfidenceCount: number;
  duplicateCount: number;
}

export function SummaryCards({
  totalTransactions,
  totalCredits,
  totalDebits,
  creditCount,
  debitCount,
  netFlow,
  lowConfidenceCount,
  duplicateCount,
}: SummaryCardsProps) {
  return (
    <section id="summary" className="scroll-mt-20">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-sm font-medium text-slate-500">Total Transactions</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {totalTransactions}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {totalTransactions === 0
              ? 'No transactions extracted yet'
              : [
                  `${creditCount} credit${creditCount === 1 ? '' : 's'}`,
                  `${debitCount} debit${debitCount === 1 ? '' : 's'}`,
                  lowConfidenceCount > 0
                    ? `${lowConfidenceCount} low confidence`
                    : null,
                  duplicateCount > 0
                    ? `${duplicateCount} possible duplicate${duplicateCount === 1 ? '' : 's'}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-sm font-medium text-slate-500">Total Credits</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
            {formatINR(totalCredits)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {creditCount === 0
              ? 'Incoming deposits and refunds'
              : `${creditCount} incoming transaction${creditCount === 1 ? '' : 's'}`}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-sm font-medium text-slate-500">Total Debits</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-rose-700 tabular-nums">
            {formatINR(totalDebits)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {debitCount === 0
              ? 'Outgoing payments and withdrawals'
              : `Net flow: ${formatINR(netFlow)}`}
          </p>
        </div>
      </div>
    </section>
  );
}
