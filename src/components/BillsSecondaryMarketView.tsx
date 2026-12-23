import { useMemo, useState } from 'react';
import type { SecondaryMarketApiResponse } from '../types/auction';
import {
  formatCompactBpsDelta,
  formatCompactNairaBn,
  formatDate,
} from '../utils/formatters';

interface BillsSecondaryMarketViewProps {
  data: SecondaryMarketApiResponse | null;
  isLoading: boolean;
}

type BillTypeFilter = 'ALL' | 'NTB' | 'OMO';

function renderBpsChange(bps: number | null) {
  if (bps === null) {
    return <span className="text-slate-400">—</span>;
  }
  const color =
    bps > 0
      ? 'text-rose-700 font-semibold'
      : bps < 0
      ? 'text-emerald-700 font-semibold'
      : 'text-slate-500';
  return <span className={color}>{formatCompactBpsDelta(bps)}</span>;
}

export function BillsSecondaryMarketView({
  data,
  isLoading,
}: BillsSecondaryMarketViewProps) {
  const [filter, setFilter] = useState<BillTypeFilter>('ALL');

  const rows = useMemo(() => {
    if (!data) return [];
    const list = filter === 'ALL' ? data.bills : data.bills.filter((b) => b.type === filter);
    return [...list].sort((a, b) => {
      const dateCmp = a.maturityDate.localeCompare(b.maturityDate);
      if (dateCmp !== 0) return dateCmp;
      if (a.type !== b.type) return a.type === 'NTB' ? -1 : 1;
      return 0;
    });
  }, [data, filter]);

  if (isLoading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg px-6 py-12 text-center text-xs text-slate-500">
        Loading live FMDQ Bills Secondary Market closing quotes...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg px-6 py-12 text-center text-xs text-slate-500">
        Secondary market quotes are temporarily unavailable and will retry automatically.
      </div>
    );
  }

  const ntbCount = data.bills.filter((b) => b.type === 'NTB').length;
  const omoCount = data.bills.filter((b) => b.type === 'OMO').length;

  return (
    <article className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      {/* Compact FMDQ Turnover & Segment Bar */}
      <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
          <span className="font-sans font-semibold text-slate-900">
            FMDQ Close: {formatDate(data.asOfDate)}
          </span>
          {data.turnover.ntbAvgDailyBn !== null && (
            <span>
              <span className="font-sans font-medium text-emerald-800">NTB Vol:</span>{' '}
              {formatCompactNairaBn(data.turnover.ntbAvgDailyBn)}/day
              {data.turnover.ntbYtdBn !== null && (
                <span className="text-slate-400">
                  {' '}
                  ({formatCompactNairaBn(data.turnover.ntbYtdBn)} YTD)
                </span>
              )}
            </span>
          )}
          {data.turnover.omoAvgDailyBn !== null && (
            <span>
              <span className="font-sans font-medium text-amber-800">OMO Vol:</span>{' '}
              {formatCompactNairaBn(data.turnover.omoAvgDailyBn)}/day
              {data.turnover.omoYtdBn !== null && (
                <span className="text-slate-400">
                  {' '}
                  ({formatCompactNairaBn(data.turnover.omoYtdBn)} YTD)
                </span>
              )}
            </span>
          )}
          {data.moneyMarket.overnightPct !== null && (
            <span className="text-slate-500">
              O/N {data.moneyMarket.overnightPct.toFixed(2)}%
              {data.moneyMarket.oprPct !== null
                ? ` · OPR ${data.moneyMarket.oprPct.toFixed(2)}%`
                : ''}
            </span>
          )}
        </div>

        <div
          role="group"
          aria-label="Filter secondary market bills"
          className="inline-flex items-center p-0.5 bg-slate-200/70 rounded-md shrink-0"
        >
          {(
            [
              { label: `All (${data.bills.length})`, value: 'ALL' },
              { label: `NTB (${ntbCount})`, value: 'NTB' },
              { label: `OMO (${omoCount})`, value: 'OMO' },
            ] as const
          ).map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setFilter(item.value)}
              className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                filter === item.value
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Zero-Scroll Bills Closing Board */}
      <div className="w-full">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-[8px] sm:text-[10.5px] font-semibold uppercase leading-tight tracking-normal sm:tracking-wider text-slate-500">
              <th className="py-2 pl-1.5 sm:pl-4 pr-1 sm:pr-1.5 whitespace-nowrap">Security</th>
              <th className="py-2 px-0.5 sm:px-1.5 text-right sm:whitespace-nowrap">
                Bid / Offer
              </th>
              <th className="py-2 px-0.5 sm:px-1.5 text-right sm:whitespace-nowrap">
                Close / Traded
              </th>
              <th className="py-2 px-0.5 sm:px-1.5 text-right sm:whitespace-nowrap">
                True Yield
              </th>
              <th className="py-2 px-0.5 sm:px-1.5 text-right whitespace-nowrap">1D Chg</th>
              <th className="py-2 pl-0.5 sm:pl-1.5 pr-1.5 sm:pr-4 text-right sm:whitespace-nowrap">
                Vol / Outst.
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-[8.5px] sm:text-[11px] lg:text-xs tracking-[-0.02em] sm:tracking-normal">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 px-4 text-center text-xs text-slate-500">
                  No active secondary market bills available for this filter.
                </td>
              </tr>
            ) : (
              rows.map((bill) => {
                const isNtb = bill.type === 'NTB';
                return (
                  <tr
                    key={bill.id}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="py-2 pl-1.5 sm:pl-4 pr-1 sm:pr-1.5 align-top whitespace-nowrap">
                      <div className="font-semibold text-slate-900 font-mono tabular-nums">
                        {bill.security}
                      </div>
                      <div className="text-[8px] sm:text-[10.5px] text-slate-500 flex items-center gap-1 sm:gap-1.5">
                        <span
                          className={
                            isNtb
                              ? 'text-emerald-800 font-semibold'
                              : 'text-amber-800 font-semibold'
                          }
                        >
                          {bill.isSpecialOmo ? 'Special OMO' : bill.type}
                        </span>
                        <span className="font-mono tabular-nums">
                          {bill.daysToMaturity}d
                        </span>
                        <span className="text-slate-400">
                          · {bill.quoteSource === 'FMDQ' ? 'FMDQ' : 'Curve'}
                        </span>
                      </div>
                    </td>

                    <td className="py-2 px-0.5 sm:px-1.5 align-top text-right font-mono tabular-nums text-slate-700 whitespace-nowrap leading-tight">
                      <span className="block sm:inline">{bill.bidDiscount.toFixed(2)}%</span>
                      <span className="hidden sm:inline text-slate-400"> / </span>
                      <span className="block sm:inline text-slate-500 sm:text-slate-700">
                        {bill.offerDiscount.toFixed(2)}%
                      </span>
                    </td>

                    <td className="py-2 px-0.5 sm:px-1.5 align-top text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                      {bill.closingDiscount.toFixed(2)}%
                    </td>

                    <td className="py-2 px-0.5 sm:px-1.5 align-top text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {bill.closingYield.toFixed(2)}%
                    </td>

                    <td className="py-2 px-0.5 sm:px-1.5 align-top text-right font-mono tabular-nums whitespace-nowrap">
                      {renderBpsChange(bill.changeBps)}
                    </td>

                    <td className="py-2 pl-0.5 sm:pl-1.5 pr-1.5 sm:pr-4 align-top text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="text-slate-700">
                        {bill.tradedVolumeBn !== null
                          ? formatCompactNairaBn(bill.tradedVolumeBn)
                          : '—'}
                      </div>
                      {bill.outstandingBn !== null ? (
                        <div className="text-[7.5px] sm:text-[10px] text-slate-400">
                          Outst. {formatCompactNairaBn(bill.outstandingBn)}
                        </div>
                      ) : bill.isSpecialOmo ? (
                        <div className="text-[7.5px] sm:text-[10px] font-sans text-slate-400">
                          Undisclosed
                        </div>
                      ) : null}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Transparent Data Source Footnote */}
      <div className="px-3.5 sm:px-4 py-2.5 border-t border-slate-200 bg-slate-50/40 text-[11px] text-slate-500 leading-relaxed">
        Benchmark closing discount rates, true yields, and daily moves are fetched live from FMDQ
        Securities Exchange; off-the-run unexpired CBN bills are interpolated along the live FMDQ
        curve. Two-way Bid / Offer discount quotes reflect standard Nigerian OTC inter-dealer
        spreads around the FMDQ close (Bid discount &gt; Offer discount). Aggregate NTB and OMO
        traded volumes come from FMDQ Market Turnover; per-ISIN daily deal tickets are not
        disclosed on FMDQ&apos;s public feed (shown as — alongside CBN outstanding issue size).
      </div>
    </article>
  );
}
