import { useMemo, useState } from 'react';
import type { SecondaryMarketApiResponse } from '../types/auction';
import {
  formatCompactBpsDelta,
  formatCompactNairaBn,
  formatDate,
} from '../utils/formatters';

interface BondsSecondaryMarketViewProps {
  data: SecondaryMarketApiResponse | null;
  isLoading: boolean;
}

type BondIssuerFilter = 'ALL' | 'Sovereign' | 'NON_SOV';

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

export function BondsSecondaryMarketView({
  data,
  isLoading,
}: BondsSecondaryMarketViewProps) {
  const [filter, setFilter] = useState<BondIssuerFilter>('ALL');

  const rows = useMemo(() => {
    if (!data) return [];
    if (filter === 'ALL') return data.bonds;
    if (filter === 'Sovereign') return data.bonds.filter((b) => b.issuerType === 'Sovereign');
    return data.bonds.filter((b) => b.issuerType !== 'Sovereign');
  }, [data, filter]);

  if (isLoading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg px-6 py-12 text-center text-xs text-slate-500">
        Loading live FMDQ Bonds Secondary Market closing quotes...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg px-6 py-12 text-center text-xs text-slate-500">
        Secondary market bond quotes are temporarily unavailable and will retry automatically.
      </div>
    );
  }

  const sovCount = data.bonds.filter((b) => b.issuerType === 'Sovereign').length;
  const nonSovCount = data.bonds.length - sovCount;

  return (
    <article className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      {/* Compact FMDQ Turnover & Issuer Filter Bar */}
      <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
          <span className="font-sans font-semibold text-slate-900">
            FMDQ Close: {formatDate(data.asOfDate)}
          </span>
          {data.turnover.bondsAvgDailyBn !== null && (
            <span>
              <span className="font-sans font-medium text-blue-900">FGN Bonds Vol:</span>{' '}
              {formatCompactNairaBn(data.turnover.bondsAvgDailyBn)}/day
              {data.turnover.bondsYtdBn !== null && (
                <span className="text-slate-400">
                  {' '}
                  ({formatCompactNairaBn(data.turnover.bondsYtdBn)} YTD)
                </span>
              )}
            </span>
          )}
          {data.turnover.sukukYtdBn !== null && (
            <span className="text-slate-500">
              Sukuk YTD {formatCompactNairaBn(data.turnover.sukukYtdBn)}
            </span>
          )}
        </div>

        <div
          role="group"
          aria-label="Filter secondary market bonds"
          className="inline-flex items-center p-0.5 bg-slate-200/70 rounded-md shrink-0"
        >
          {(
            [
              { label: `All (${data.bonds.length})`, value: 'ALL' },
              { label: `FGN (${sovCount})`, value: 'Sovereign' },
              { label: `Corp / State (${nonSovCount})`, value: 'NON_SOV' },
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

      {/* Zero-Scroll Bonds Closing Board */}
      <div className="w-full">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-[8px] sm:text-[10.5px] font-semibold uppercase leading-tight tracking-normal sm:tracking-wider text-slate-500">
              <th className="py-2 pl-1.5 sm:pl-4 pr-1 sm:pr-1.5">Security</th>
              <th className="py-2 px-0.5 sm:px-1.5 text-right sm:whitespace-nowrap">
                Bid / Offer
              </th>
              <th className="py-2 px-0.5 sm:px-1.5 text-right sm:whitespace-nowrap">
                Close / Traded
              </th>
              <th className="py-2 px-0.5 sm:px-1.5 text-right sm:whitespace-nowrap">
                Clean Px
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
                  No secondary market bonds available for this filter.
                </td>
              </tr>
            ) : (
              rows.map((bond) => {
                const issuerClass =
                  bond.issuerType === 'Sovereign'
                    ? 'text-blue-900 font-semibold'
                    : bond.issuerType === 'State'
                    ? 'text-teal-800 font-semibold'
                    : 'text-slate-600 font-semibold';

                return (
                  <tr
                    key={bond.id}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="py-2 pl-1.5 sm:pl-4 pr-1 sm:pr-1.5 align-top min-w-0">
                      <div className="font-semibold text-slate-900 leading-snug break-words">
                        {bond.security}
                      </div>
                      <div className="text-[8px] sm:text-[10.5px] text-slate-500 flex flex-wrap items-center gap-x-1 sm:gap-x-1.5 mt-0.5">
                        <span className={issuerClass}>{bond.issuerType}</span>
                        <span className="font-mono tabular-nums">
                          {bond.yearsToMaturity.toFixed(1)}Y
                        </span>
                        <span className="text-slate-400">
                          · {bond.quoteSource === 'FMDQ' ? 'FMDQ' : 'Curve'}
                        </span>
                      </div>
                    </td>

                    <td className="py-2 px-0.5 sm:px-1.5 align-top text-right font-mono tabular-nums text-slate-700 whitespace-nowrap leading-tight">
                      <span className="block sm:inline">{bond.bidYield.toFixed(2)}%</span>
                      <span className="hidden sm:inline text-slate-400"> / </span>
                      <span className="block sm:inline text-slate-500 sm:text-slate-700">
                        {bond.offerYield.toFixed(2)}%
                      </span>
                    </td>

                    <td className="py-2 px-0.5 sm:px-1.5 align-top text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                      {bond.closingYield.toFixed(2)}%
                    </td>

                    <td className="py-2 px-0.5 sm:px-1.5 align-top text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {bond.closingPrice.toFixed(2)}
                    </td>

                    <td className="py-2 px-0.5 sm:px-1.5 align-top text-right font-mono tabular-nums whitespace-nowrap">
                      {renderBpsChange(bond.changeBps)}
                    </td>

                    <td className="py-2 pl-0.5 sm:pl-1.5 pr-1.5 sm:pr-4 align-top text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="text-slate-700">
                        {bond.tradedVolumeBn !== null
                          ? formatCompactNairaBn(bond.tradedVolumeBn)
                          : '—'}
                      </div>
                      {bond.outstandingBn !== null && (
                        <div className="text-[7.5px] sm:text-[10px] text-slate-400">
                          Outst. {formatCompactNairaBn(bond.outstandingBn)}
                        </div>
                      )}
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
        Closing yields, clean prices, and daily yield changes are fetched live from FMDQ
        Securities Exchange; active DMO FGN bonds outside FMDQ&apos;s benchmark widget are anchored
        to the latest DMO clearing rates and live sovereign curve. Two-way Bid / Offer yields
        reflect standard Nigerian OTC bond spreads around the FMDQ close (Bid yield &gt; Offer
        yield). Aggregate FGN Bond turnover comes from FMDQ Market Turnover; per-ISIN daily deal
        tickets are not published on FMDQ&apos;s public feed (shown as — alongside post-auction
        total issuance).
      </div>
    </article>
  );
}
