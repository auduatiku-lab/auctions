import { useMemo, useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import type { BondQuarterCalendar, CalendarRowStatus } from '../types/auction';
import { formatNairaBn, formatShortDate } from '../utils/formatters';

interface QuarterlyBondCalendarViewProps {
  quarters: BondQuarterCalendar[];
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

export function QuarterlyBondCalendarView({
  quarters,
  isLoading,
  isRefreshing,
  onRefresh,
}: QuarterlyBondCalendarViewProps) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const activeQuarter = useMemo(() => {
    if (quarters.length === 0) return null;
    if (selectedKey) {
      const found = quarters.find((q) => q.quarterKey === selectedKey);
      if (found) return found;
    }
    return quarters[0];
  }, [quarters, selectedKey]);

  const securityTotals = useMemo(() => {
    if (!activeQuarter) return [];
    const map = new Map<
      string,
      {
        securityName: string;
        sessions: number;
        totalOfferBn: number;
        totalAllottedBn: number;
        hasAllotted: boolean;
        latestMarginalRate: number | null;
      }
    >();

    for (const row of activeQuarter.rows) {
      for (const tr of row.tranches) {
        const key = tr.securityName;
        const existing = map.get(key) ?? {
          securityName: key,
          sessions: 0,
          totalOfferBn: 0,
          totalAllottedBn: 0,
          hasAllotted: false,
          latestMarginalRate: null,
        };
        existing.sessions += 1;
        existing.totalOfferBn = Math.round((existing.totalOfferBn + tr.offeredBn) * 100) / 100;
        if (tr.allottedBn !== null && tr.allottedBn !== undefined) {
          existing.totalAllottedBn =
            Math.round((existing.totalAllottedBn + tr.allottedBn) * 100) / 100;
          existing.hasAllotted = true;
        }
        if (tr.marginalRate !== null && tr.marginalRate !== undefined) {
          existing.latestMarginalRate = tr.marginalRate;
        }
        map.set(key, existing);
      }
    }

    return [...map.values()].sort((a, b) => b.totalOfferBn - a.totalOfferBn);
  }, [activeQuarter]);

  if (isLoading && !activeQuarter) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg px-6 py-12 text-center text-xs text-slate-500">
        Loading official DMO Quarterly FGN Bond Issuance Calendar...
      </div>
    );
  }

  if (!activeQuarter) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg px-6 py-12 text-center space-y-2">
        <p className="text-sm font-medium text-slate-800">
          Quarterly FGN Bond calendar data is temporarily unavailable.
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
  const remainingRows = activeQuarter.rows.filter((r) => r.status !== 'completed');
  const remainingOfferBn = remainingRows.reduce((s, r) => s + r.totalOfferBn, 0);

  return (
    <article className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      {/* Header & Quarter Selector */}
      <div className="px-4 sm:px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-slate-500">
            <span className="uppercase tracking-wider font-semibold text-blue-900">
              FGN Bond Issuance Calendar
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span>{activeQuarter.rows.length} monthly auctions</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span>{activeQuarter.sourceLabel}</span>
          </div>
          <h2 className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900">
            Quarterly FGN Bond Issuance Calendar — {activeQuarter.label}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {quarters.length > 1 && (
            <div
              role="group"
              aria-label="Select FGN Bond calendar quarter"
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
            Across {activeQuarter.rows.length} monthly DMO tenders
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
            {completedCount} of {activeQuarter.rows.length} monthly auctions cleared
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            {remainingRows.length > 0 ? 'Pending / Upcoming' : 'Quarter Execution'}
          </div>
          <div className="mt-0.5 font-mono text-base font-bold text-blue-900 tabular-nums">
            {remainingRows.length > 0 ? formatNairaBn(remainingOfferBn) : 'Completed'}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            {remainingRows.length > 0
              ? `${remainingRows.length} ${remainingRows.length === 1 ? 'auction' : 'auctions'} awaiting release or upcoming`
              : 'All monthly auctions published'}
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Calendar Status
          </div>
          <div className="mt-0.5 text-base font-bold text-slate-900">
            {activeQuarter.isRevised ? 'Revised Schedule' : 'Original Schedule'}
          </div>
          <div className="text-[11px] text-slate-500">
            {securityTotals.length} benchmark FGN bond lines
          </div>
        </div>
      </div>

      {/* Monthly Schedule Table */}
      <div className="w-full">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-[7.5px] sm:text-[10.5px] leading-tight font-semibold uppercase tracking-normal sm:tracking-wider text-slate-500">
              <th className="py-2 pl-1.5 sm:pl-4 pr-1 sm:pr-1.5 whitespace-nowrap">Date</th>
              <th className="py-2 px-1 sm:px-2.5">Securities &amp; Offer</th>
              <th className="py-2 px-1 sm:px-2 text-right whitespace-nowrap">Offer</th>
              <th className="py-2 px-1 sm:px-2 text-right whitespace-nowrap">
                <span className="sm:hidden">Allot.</span>
                <span className="hidden sm:inline">Allotted</span>
              </th>
              <th className="py-2 px-1 sm:px-2 text-right whitespace-nowrap">Rate</th>
              <th className="py-2 pl-1 sm:pl-2 pr-1.5 sm:pr-4 text-right whitespace-nowrap">
                Status
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 text-[8px] sm:text-[11px] lg:text-xs tracking-[-0.02em] sm:tracking-normal">
            {activeQuarter.rows.map((row) => {
              const isHighlight = row.status !== 'completed';
              return (
                <tr
                  key={row.auctionDate}
                  className={
                    isHighlight
                      ? 'bg-amber-50/30 hover:bg-amber-50/50 transition-colors'
                      : 'hover:bg-slate-50/80 transition-colors'
                  }
                >
                  <td className="py-2 sm:py-2.5 pl-1.5 sm:pl-4 pr-1 sm:pr-1.5 align-top sm:whitespace-nowrap leading-tight">
                    <div className="font-semibold text-slate-900">
                      {formatShortDate(row.auctionDate)}
                    </div>
                    <div className="text-[7.5px] sm:text-[10.5px] text-slate-500 mt-0.5">
                      Settles {formatShortDate(row.settlementDate)}
                    </div>
                    {row.revised && (
                      <div className="text-[7.5px] sm:text-[10.5px] font-medium text-amber-700 mt-0.5">
                        Revised
                      </div>
                    )}
                  </td>

                  <td className="py-2 sm:py-2.5 px-1 sm:px-2.5 align-top min-w-0">
                    <div className="space-y-1">
                      {row.tranches.map((tr) => (
                        <div
                          key={`${row.auctionDate}-${tr.securityName}`}
                          className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0 sm:gap-2 text-[8px] sm:text-[11px] lg:text-xs leading-tight"
                        >
                          <span className="font-medium text-slate-800 tracking-tight sm:whitespace-nowrap">
                            {tr.securityName}
                          </span>
                          <span className="font-mono tabular-nums text-slate-600 whitespace-nowrap">
                            {formatCompactBn(tr.offeredBn)}
                            {tr.marginalRate !== null && tr.marginalRate !== undefined && (
                              <span className="ml-1 sm:ml-1.5 text-slate-900 font-semibold">
                                @{tr.marginalRate.toFixed(2)}%
                              </span>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  </td>

                  <td className="py-2 sm:py-2.5 px-1 sm:px-2 align-top text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                    {formatNairaBn(row.totalOfferBn)}
                  </td>

                  <td className="py-2 sm:py-2.5 px-1 sm:px-2 align-top text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {row.actualAllottedBn !== null
                      ? formatNairaBn(row.actualAllottedBn)
                      : '—'}
                  </td>

                  <td className="py-2 sm:py-2.5 px-1 sm:px-2 align-top text-right font-mono tabular-nums font-medium text-slate-900 sm:whitespace-nowrap leading-tight">
                    {row.marginalRateRange
                      ? row.marginalRateRange.replace(/\s*–\s*/g, '–')
                      : '—'}
                  </td>

                  <td className="py-2 sm:py-2.5 pl-1 sm:pl-2 pr-1.5 sm:pr-4 align-top text-right whitespace-nowrap text-[8px] sm:text-[11px]">
                    {renderStatus(row.status)}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-slate-200 bg-slate-50 font-mono text-[8px] sm:text-[11px] lg:text-xs font-bold text-slate-900 tabular-nums tracking-[-0.02em] sm:tracking-normal">
              <td className="py-2 pl-1.5 sm:pl-4 pr-1 sm:pr-1.5 font-sans text-[8px] sm:text-[11px] uppercase tracking-normal sm:tracking-wider text-slate-600">
                Total
              </td>
              <td className="py-2 px-1 sm:px-2.5 font-sans text-[8px] sm:text-[11px] font-medium text-slate-500">
                {activeQuarter.rows.reduce((s, r) => s + r.tranches.length, 0)} tranches across{' '}
                {activeQuarter.rows.length} auctions
              </td>
              <td className="py-2 px-1 sm:px-2 text-right whitespace-nowrap">
                {formatNairaBn(activeQuarter.totalOfferBn)}
              </td>
              <td className="py-2 px-1 sm:px-2 text-right whitespace-nowrap">
                {activeQuarter.totalAllottedBn > 0
                  ? formatNairaBn(activeQuarter.totalAllottedBn)
                  : '—'}
              </td>
              <td className="py-2 px-1 sm:px-2 text-right text-slate-400">—</td>
              <td className="py-2 pl-1 sm:pl-2 pr-1.5 sm:pr-4 text-right font-sans text-[8px] sm:text-[11px] font-medium text-slate-500 whitespace-nowrap">
                {completedCount}/{activeQuarter.rows.length}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Per-Security Quarter Summary */}
      {securityTotals.length > 0 && (
        <div className="border-t border-slate-200">
          <div className="px-2.5 sm:px-5 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-1">
            <h3 className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-slate-600">
              {activeQuarter.label} Supply by Bond Line
            </h3>
            <span className="text-[10px] sm:text-[10.5px] text-slate-500">
              Scheduled offer vs. cumulative quarter allotment
            </span>
          </div>
          <div className="w-full">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-100 text-[8px] sm:text-[10.5px] font-semibold uppercase tracking-normal sm:tracking-wider text-slate-500">
                  <th className="py-1.5 pl-1.5 sm:pl-4 pr-1 sm:pr-1.5">Security</th>
                  <th className="py-1.5 px-1 sm:px-1.5 text-right whitespace-nowrap">Tenders</th>
                  <th className="py-1.5 px-1 sm:px-1.5 text-right whitespace-nowrap">Offered</th>
                  <th className="py-1.5 px-1 sm:px-1.5 text-right whitespace-nowrap">Allotted</th>
                  <th className="py-1.5 pl-1 sm:pl-1.5 pr-1.5 sm:pr-4 text-right whitespace-nowrap">
                    Latest Rate
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[8.5px] sm:text-[11px] lg:text-xs tracking-[-0.02em] sm:tracking-normal">
                {securityTotals.map((item) => (
                  <tr key={item.securityName} className="hover:bg-slate-50/70">
                    <td className="py-1.5 pl-1.5 sm:pl-4 pr-1 sm:pr-1.5 font-medium text-slate-900 tracking-tight sm:whitespace-nowrap">
                      {item.securityName}
                    </td>
                    <td className="py-1.5 px-1 sm:px-1.5 text-right font-mono tabular-nums text-slate-600">
                      {item.sessions}
                    </td>
                    <td className="py-1.5 px-1 sm:px-1.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {formatCompactBn(item.totalOfferBn)}
                    </td>
                    <td className="py-1.5 px-1 sm:px-1.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {item.hasAllotted ? formatCompactBn(item.totalAllottedBn) : '—'}
                    </td>
                    <td className="py-1.5 pl-1 sm:pl-1.5 pr-1.5 sm:pr-4 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                      {item.latestMarginalRate !== null
                        ? `${item.latestMarginalRate.toFixed(2)}%`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Footer Note & Official DMO PDF Links */}
      <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-slate-500 leading-relaxed">
        <p>
          {activeQuarter.note ??
            'Official quarterly FGN Bond Issuance Calendar synced directly from the Debt Management Office (dmo.gov.ng). Automatically surfaces new quarterly calendars (including Q1 2027) upon publication.'}
        </p>
        {activeQuarter.sourceUrls.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {activeQuarter.sourceUrls.slice(0, 2).map((src) => (
              <a
                key={src.uri}
                href={src.uri}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-blue-900 hover:text-blue-950 whitespace-nowrap"
              >
                <span>Official DMO PDF</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}
