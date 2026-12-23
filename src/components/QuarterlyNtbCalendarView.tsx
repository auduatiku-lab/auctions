import { useMemo, useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import type { CalendarRowStatus, NtbQuarterCalendar } from '../types/auction';
import { formatNairaBn, formatShortDate } from '../utils/formatters';

interface QuarterlyNtbCalendarViewProps {
  quarters: NtbQuarterCalendar[];
  isLoading: boolean;
  isRefreshing: boolean;
  onRefresh: () => void;
}

function formatCompactBn(val: number): string {
  if (val <= 0) return '—';
  if (val >= 1000) return `₦${(val / 1000).toFixed(2)}T`;
  return Number.isInteger(val) ? `₦${val}B` : `₦${val.toFixed(2)}B`;
}

function renderStatus(status: CalendarRowStatus) {
  switch (status) {
    case 'completed':
      return <span className="text-slate-500 font-medium">Done</span>;
    case 'awaiting_result':
      return <span className="text-amber-700 font-semibold">Pending</span>;
    case 'upcoming':
      return <span className="text-emerald-700 font-semibold">Upcoming</span>;
  }
}

export function QuarterlyNtbCalendarView({
  quarters,
  isLoading,
  isRefreshing,
  onRefresh,
}: QuarterlyNtbCalendarViewProps) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const activeQuarter = useMemo(() => {
    if (quarters.length === 0) return null;
    if (selectedKey) {
      const found = quarters.find((q) => q.quarterKey === selectedKey);
      if (found) return found;
    }
    return quarters[0];
  }, [quarters, selectedKey]);

  if (isLoading && !activeQuarter) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg px-6 py-12 text-center text-xs text-slate-500">
        Loading official CBN Quarterly NTB Issuance Calendar...
      </div>
    );
  }

  if (!activeQuarter) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg px-6 py-12 text-center space-y-2">
        <p className="text-sm font-medium text-slate-800">
          Quarterly NTB calendar data is temporarily unavailable.
        </p>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:border-slate-300 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Retry sync</span>
        </button>
      </div>
    );
  }

  const completedCount = activeQuarter.rows.filter((r) => r.status === 'completed').length;
  const upcomingRows = activeQuarter.rows.filter((r) => r.status !== 'completed');
  const remainingOfferBn = upcomingRows.reduce((sum, r) => sum + r.totalOfferBn, 0);
  const share364Pct =
    activeQuarter.totalOfferBn > 0
      ? ((activeQuarter.totalOffer364Bn / activeQuarter.totalOfferBn) * 100).toFixed(1)
      : '0.0';
  const showMaturingCol = activeQuarter.totalMaturingBn !== null;

  return (
    <article className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      {/* Header & Quarter Selector */}
      <div className="px-4 sm:px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-slate-500">
            <span className="uppercase tracking-wider font-semibold text-emerald-800">
              NTB Issuance Programme
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span>{activeQuarter.rows.length} auction sessions</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span>{activeQuarter.sourceLabel}</span>
          </div>
          <h2 className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900">
            Quarterly Nigerian Treasury Bills Calendar — {activeQuarter.label}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {quarters.length > 1 && (
            <div
              role="group"
              aria-label="Select NTB calendar quarter"
              className="inline-flex items-center p-0.5 bg-slate-100 rounded-md"
            >
              {quarters.map((q) => {
                const isSelected = q.quarterKey === activeQuarter.quarterKey;
                return (
                  <button
                    key={q.quarterKey}
                    type="button"
                    onClick={() => setSelectedKey(q.quarterKey)}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      isSelected
                        ? 'bg-white text-slate-900 shadow-xs font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {q.label}
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            className="h-8 inline-flex items-center gap-1.5 px-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:border-slate-300 hover:text-slate-950 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{isRefreshing ? 'Syncing' : 'Sync'}</span>
          </button>
        </div>
      </div>

      {/* Compact Unboxed KPI Summary Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/50">
        <div className="px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Total Quarter Offer
          </div>
          <div className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">
            {formatNairaBn(activeQuarter.totalOfferBn)}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            Across {activeQuarter.rows.length} weekly/bi-weekly dates
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            364-Day Share
          </div>
          <div className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">
            {share364Pct}%
          </div>
          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
            {formatNairaBn(activeQuarter.totalOffer364Bn)} long-bill supply
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Actual Allotted
          </div>
          <div className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">
            {activeQuarter.totalAllottedBn > 0
              ? formatNairaBn(activeQuarter.totalAllottedBn)
              : '—'}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            {completedCount} of {activeQuarter.rows.length} auctions completed
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            {upcomingRows.length > 0 ? 'Remaining Offer' : 'Quarter Status'}
          </div>
          <div className="mt-0.5 font-mono text-base font-bold text-emerald-800 tabular-nums">
            {upcomingRows.length > 0 ? formatNairaBn(remainingOfferBn) : 'Completed'}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            {upcomingRows.length > 0
              ? `${upcomingRows.length} scheduled ${upcomingRows.length === 1 ? 'session' : 'sessions'} left`
              : activeQuarter.totalMaturingBn !== null
              ? `Maturing: ${formatNairaBn(activeQuarter.totalMaturingBn)}`
              : 'All scheduled auctions settled'}
          </div>
        </div>
      </div>

      {/* Zero-Scroll Calendar Table */}
      <div className="w-full">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-[7px] sm:text-[10.5px] leading-tight font-semibold uppercase tracking-normal sm:tracking-wider text-slate-500">
              <th className="py-2 pl-1.5 sm:pl-4 pr-0.5 sm:pr-1 whitespace-nowrap">Date</th>
              <th className="py-2 px-0.5 sm:px-1.5 text-right whitespace-nowrap">91d</th>
              <th className="py-2 px-0.5 sm:px-1.5 text-right whitespace-nowrap">182d</th>
              <th className="py-2 px-0.5 sm:px-1.5 text-right whitespace-nowrap">364d</th>
              <th className="py-2 px-0.5 sm:px-1.5 text-right whitespace-nowrap">Offer</th>
              {showMaturingCol && (
                <th className="py-2 px-0.5 sm:px-1.5 text-right whitespace-nowrap">
                  <span className="sm:hidden">Mat.</span>
                  <span className="hidden sm:inline">Maturing</span>
                </th>
              )}
              <th className="py-2 px-0.5 sm:px-1.5 text-right whitespace-nowrap">
                <span className="sm:hidden">Allot.</span>
                <span className="hidden sm:inline">Allotted</span>
              </th>
              <th className="py-2 px-0.5 sm:px-1.5 text-right sm:whitespace-nowrap">364d Stop</th>
              <th className="py-2 pl-0.5 sm:pl-1.5 pr-1.5 sm:pr-4 text-right whitespace-nowrap">
                <span className="sm:hidden">Stat.</span>
                <span className="hidden sm:inline">Status</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-[7.5px] sm:text-[11px] lg:text-xs tracking-[-0.03em] sm:tracking-normal">
            {activeQuarter.rows.map((row) => {
              const isUpcoming = row.status !== 'completed';
              return (
                <tr
                  key={row.auctionDate}
                  className={
                    isUpcoming
                      ? 'bg-emerald-50/40 hover:bg-emerald-50/70 transition-colors'
                      : 'hover:bg-slate-50/80 transition-colors'
                  }
                >
                  <td className="py-2 pl-1.5 sm:pl-4 pr-0.5 sm:pr-1 align-top leading-tight">
                    <div className="font-semibold text-slate-900 sm:whitespace-nowrap">
                      {formatShortDate(row.auctionDate)}
                    </div>
                    <div className="text-[7px] sm:text-[10.5px] text-slate-500 sm:whitespace-nowrap">
                      Settles {formatShortDate(row.settlementDate)}
                      {row.revisedAddition && (
                        <span className="ml-0.5 sm:ml-1 text-amber-700 font-medium">· Added</span>
                      )}
                    </div>
                  </td>
                  <td className="py-2 px-0.5 sm:px-1.5 align-top text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {formatCompactBn(row.offer91Bn)}
                  </td>
                  <td className="py-2 px-0.5 sm:px-1.5 align-top text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {formatCompactBn(row.offer182Bn)}
                  </td>
                  <td className="py-2 px-0.5 sm:px-1.5 align-top text-right font-mono tabular-nums text-slate-900 font-medium whitespace-nowrap">
                    {formatCompactBn(row.offer364Bn)}
                  </td>
                  <td className="py-2 px-0.5 sm:px-1.5 align-top text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                    {formatCompactBn(row.totalOfferBn)}
                  </td>
                  {showMaturingCol && (
                    <td className="py-2 px-0.5 sm:px-1.5 align-top text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {row.maturingTotalBn !== null
                        ? formatCompactBn(row.maturingTotalBn)
                        : '—'}
                    </td>
                  )}
                  <td className="py-2 px-0.5 sm:px-1.5 align-top text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {row.actualAllottedBn !== null
                      ? formatCompactBn(row.actualAllottedBn)
                      : '—'}
                  </td>
                  <td className="py-2 px-0.5 sm:px-1.5 align-top text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                    {row.stopRate364 !== null ? `${row.stopRate364.toFixed(2)}%` : '—'}
                  </td>
                  <td className="py-2 pl-0.5 sm:pl-1.5 pr-1.5 sm:pr-4 align-top text-right whitespace-nowrap text-[7.5px] sm:text-[11px]">
                    {renderStatus(row.status)}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-slate-200 bg-slate-50 font-mono text-[7.5px] sm:text-[11px] lg:text-xs font-bold text-slate-900 tabular-nums tracking-[-0.03em] sm:tracking-normal">
              <td className="py-2 pl-1.5 sm:pl-4 pr-0.5 sm:pr-1 font-sans text-[7.5px] sm:text-[11px] uppercase tracking-normal sm:tracking-wider text-slate-600">
                Total
              </td>
              <td className="py-2 px-0.5 sm:px-1.5 text-right whitespace-nowrap">
                {formatCompactBn(activeQuarter.totalOffer91Bn)}
              </td>
              <td className="py-2 px-0.5 sm:px-1.5 text-right whitespace-nowrap">
                {formatCompactBn(activeQuarter.totalOffer182Bn)}
              </td>
              <td className="py-2 px-0.5 sm:px-1.5 text-right whitespace-nowrap">
                {formatCompactBn(activeQuarter.totalOffer364Bn)}
              </td>
              <td className="py-2 px-0.5 sm:px-1.5 text-right whitespace-nowrap">
                {formatNairaBn(activeQuarter.totalOfferBn)}
              </td>
              {showMaturingCol && (
                <td className="py-2 px-0.5 sm:px-1.5 text-right whitespace-nowrap text-slate-700">
                  {activeQuarter.totalMaturingBn !== null
                    ? formatNairaBn(activeQuarter.totalMaturingBn)
                    : '—'}
                </td>
              )}
              <td className="py-2 px-0.5 sm:px-1.5 text-right whitespace-nowrap">
                {activeQuarter.totalAllottedBn > 0
                  ? formatNairaBn(activeQuarter.totalAllottedBn)
                  : '—'}
              </td>
              <td className="py-2 px-0.5 sm:px-1.5 text-right text-slate-400">—</td>
              <td className="py-2 pl-0.5 sm:pl-1.5 pr-1.5 sm:pr-4 text-right font-sans text-[7.5px] sm:text-[11px] font-medium text-slate-500 whitespace-nowrap">
                {completedCount}/{activeQuarter.rows.length}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Footer Note & Official Source Link */}
      <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-slate-500 leading-relaxed">
        <p>
          {activeQuarter.note ??
            'Official quarterly Nigerian Treasury Bills Issue Programme sourced directly from the Central Bank of Nigeria (cbn.gov.ng) and cross-referenced with live clearing results.'}
        </p>
        {activeQuarter.sourceUrl && (
          <a
            href={activeQuarter.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-emerald-800 hover:text-emerald-950 whitespace-nowrap shrink-0"
          >
            <span>Official CBN PDF</span>
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
        )}
      </div>
    </article>
  );
}
