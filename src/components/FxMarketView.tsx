import type { FxApiResponse } from '../types/auction';
import { formatDate, formatShortDate } from '../utils/formatters';

interface FxMarketViewProps {
  data: FxApiResponse | null;
  isLoading: boolean;
}

function formatFxRate(val: number): string {
  return `₦${val.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatFxDelta(changeNaira: number | null, changePct: number | null) {
  if (changeNaira === null && changePct === null) {
    return <span className="text-slate-400">—</span>;
  }
  const ref = changeNaira ?? changePct ?? 0;
  // In USD/NGN: higher rate = Naira depreciation (rose), lower rate = Naira appreciation (emerald)
  const color =
    ref > 0 ? 'text-rose-700' : ref < 0 ? 'text-emerald-700' : 'text-slate-500';
  const sign = ref > 0 ? '+' : ref < 0 ? '−' : '';
  const nairaStr =
    changeNaira !== null ? `${sign}₦${Math.abs(changeNaira).toFixed(2)}` : '';
  const pctStr =
    changePct !== null ? `${sign}${Math.abs(changePct).toFixed(2)}%` : '';

  return (
    <span className={`font-mono tabular-nums font-medium ${color}`}>
      {nairaStr}
      {nairaStr && pctStr ? ` (${pctStr})` : pctStr}
    </span>
  );
}

function getWeekdayShort(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  if (!year || !month || !day) return '';
  const dt = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(dt);
}

function getLagosIsoDate(date: Date): string {
  try {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Lagos',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
    if (/^\d{4}-\d{2}-\d{2}$/.test(formatted)) {
      return formatted;
    }
  } catch {
    // Fallback to UTC ISO date
  }
  return date.toISOString().slice(0, 10);
}

function isLagosWeekday(isoDate: string): boolean {
  const [year, month, day] = isoDate.split('-').map(Number);
  if (!year || !month || !day) return false;
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return dow >= 1 && dow <= 5;
}

function formatLagosDateAndTime(isoTs: string): string {
  const dt = new Date(isoTs);
  if (Number.isNaN(dt.getTime())) return '';
  try {
    const datePart = new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'Africa/Lagos',
    }).format(dt);
    const timePart = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Africa/Lagos',
    }).format(dt);
    return `${datePart} · ${timePart} WAT`;
  } catch {
    return isoTs.slice(0, 16).replace('T', ' ');
  }
}

export function FxMarketView({ data, isLoading }: FxMarketViewProps) {
  if (isLoading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg px-6 py-12 text-center text-xs text-slate-500">
        Loading USD/NGN official spot close and parallel market quotes...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg px-6 py-12 text-center text-xs text-slate-500">
        FX quotes are temporarily unavailable and will retry automatically.
      </div>
    );
  }

  const { intraday, official, parallel, premium, history } = data;

  // Show Indicative Intraday on the left card during Lagos trading days until CBN publishes today's Official Spot Close
  const todayLagosIso = getLagosIsoDate(new Date());
  const intradayDateLagos =
    intraday && !Number.isNaN(new Date(intraday.updatedAt).getTime())
      ? getLagosIsoDate(new Date(intraday.updatedAt))
      : null;
  const showIntradayCard = Boolean(
    intraday &&
      isLagosWeekday(todayLagosIso) &&
      official.asOfDate < todayLagosIso &&
      intradayDateLagos &&
      intradayDateLagos >= todayLagosIso
  );

  return (
    <div className="space-y-4">
      {/* Side-by-Side Indicative Intraday / Official Spot Close & Parallel Market Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {showIntradayCard && intraday ? (
          /* Indicative Intraday Card (reverts automatically to Official Spot Close once CBN publishes today's close) */
          <article className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-baseline justify-between gap-2">
              <h2 className="text-xs font-semibold text-slate-900">
                Indicative Intraday (USD/NGN)
              </h2>
              <span className="text-[11px] font-mono text-slate-500 tabular-nums whitespace-nowrap">
                {formatLagosDateAndTime(intraday.updatedAt)}
              </span>
            </div>

            <div className="p-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="text-[10.5px] font-medium uppercase tracking-wider text-slate-500">
                    Live Spot
                  </div>
                  <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-slate-900 tabular-nums tracking-tight">
                    {formatFxRate(intraday.rate)}
                  </div>
                </div>
                <div>
                  <div className="text-[10.5px] font-medium uppercase tracking-wider text-slate-500">
                    {intraday.dayLow !== null && intraday.dayHigh !== null
                      ? 'Intraday Low / High'
                      : 'Prior Official Close'}
                  </div>
                  {intraday.dayLow !== null && intraday.dayHigh !== null ? (
                    <div className="mt-1.5 font-mono text-sm sm:text-base font-semibold text-slate-800 tabular-nums tracking-tight">
                      ₦{intraday.dayLow.toFixed(2)} – ₦{intraday.dayHigh.toFixed(2)}
                    </div>
                  ) : (
                    <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-slate-900 tabular-nums tracking-tight">
                      {formatFxRate(official.offer)}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-slate-600 tabular-nums">
                <span>
                  Prior Close ({formatShortDate(official.asOfDate)}){' '}
                  <span className="font-mono font-medium text-slate-800">
                    {formatFxRate(official.bid)} / {formatFxRate(official.offer)}
                  </span>
                </span>
                <span>
                  DoD {formatFxDelta(intraday.changeNaira, intraday.changePct)}
                </span>
              </div>
              <div className="mt-1.5 text-[10.5px] text-slate-500">
                {intraday.sourceLabel} · Reverts to Official Spot Close after market close
              </div>
            </div>
          </article>
        ) : (
          /* Official Spot Close Card */
          <article className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-baseline justify-between gap-2">
              <h2 className="text-xs font-semibold text-slate-900">
                Official Spot Close (USD/NGN)
              </h2>
              <span className="text-[11px] font-mono text-slate-500 tabular-nums whitespace-nowrap">
                {formatDate(official.asOfDate)}
              </span>
            </div>

            <div className="p-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="text-[10.5px] font-medium uppercase tracking-wider text-slate-500">
                    Bid (Buying)
                  </div>
                  <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-slate-900 tabular-nums tracking-tight">
                    {formatFxRate(official.bid)}
                  </div>
                </div>
                <div>
                  <div className="text-[10.5px] font-medium uppercase tracking-wider text-slate-500">
                    Offer (Selling)
                  </div>
                  <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-slate-900 tabular-nums tracking-tight">
                    {formatFxRate(official.offer)}
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-slate-600 tabular-nums">
                <span>
                  Spread{' '}
                  <span className="font-mono font-medium text-slate-800">
                    ₦{official.spread.toFixed(2)}
                  </span>
                </span>
                <span>
                  DoD {formatFxDelta(official.changeNaira, official.changePct)}
                </span>
              </div>
              <div className="mt-1.5 text-[10.5px] text-slate-500">
                {official.sourceLabel}
              </div>
            </div>
          </article>
        )}

        {/* Parallel Market Card */}
        <article className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-baseline justify-between gap-2">
            <h2 className="text-xs font-semibold text-slate-900">
              Parallel Market (USD/NGN)
            </h2>
            <span className="text-[11px] font-mono text-slate-500 tabular-nums whitespace-nowrap">
              {formatDate(parallel.asOfDate)}
            </span>
          </div>

          <div className="p-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="text-[10.5px] font-medium uppercase tracking-wider text-slate-500">
                  Bid (Buying)
                </div>
                <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-slate-900 tabular-nums tracking-tight">
                  {formatFxRate(parallel.bid)}
                </div>
              </div>
              <div>
                <div className="text-[10.5px] font-medium uppercase tracking-wider text-slate-500">
                  Offer (Selling)
                </div>
                <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-slate-900 tabular-nums tracking-tight">
                  {formatFxRate(parallel.offer)}
                </div>
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-slate-600 tabular-nums">
              <span>
                Spread{' '}
                <span className="font-mono font-medium text-slate-800">
                  ₦{parallel.spread.toFixed(2)}
                </span>
              </span>
              <span>
                DoD {formatFxDelta(parallel.changeNaira, parallel.changePct)}
              </span>
            </div>
            <div className="mt-1.5 text-[10.5px] text-slate-500">
              {parallel.sourceLabel}
            </div>
          </div>
        </article>
      </div>

      {/* Market Comparison Summary Table */}
      <article className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="w-full">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[8.5px] sm:text-[10.5px] font-semibold uppercase tracking-normal sm:tracking-wider text-slate-500">
                <th className="py-2 pl-2 sm:pl-4 pr-1 sm:pr-1.5">Market Window</th>
                <th className="py-2 px-1 sm:px-1.5 text-right whitespace-nowrap">Bid</th>
                <th className="py-2 px-1 sm:px-1.5 text-right whitespace-nowrap">Offer</th>
                <th className="py-2 px-1 sm:px-1.5 text-right whitespace-nowrap">Spread</th>
                <th className="py-2 pl-1.5 pr-2.5 sm:pr-4 text-right whitespace-nowrap hidden sm:table-cell">
                  As Of
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[9px] sm:text-[11px] lg:text-xs font-mono tabular-nums tracking-[-0.015em] sm:tracking-normal">
              <tr className="hover:bg-slate-50/80 transition-colors">
                <td className="py-2 sm:py-2.5 pl-2 sm:pl-4 pr-1 sm:pr-1.5 font-sans">
                  <div className="font-semibold text-slate-900 leading-snug">
                    Official Spot Close (CBN / NFEM)
                  </div>
                </td>
                <td className="py-2 sm:py-2.5 px-1 sm:px-1.5 text-right font-semibold text-slate-900 whitespace-nowrap">
                  {formatFxRate(official.bid)}
                </td>
                <td className="py-2 sm:py-2.5 px-1 sm:px-1.5 text-right font-semibold text-slate-900 whitespace-nowrap">
                  {formatFxRate(official.offer)}
                </td>
                <td className="py-2 sm:py-2.5 px-1 sm:px-1.5 text-right text-slate-600 whitespace-nowrap">
                  ₦{official.spread.toFixed(2)}
                </td>
                <td className="py-2 sm:py-2.5 pl-1.5 pr-2.5 sm:pr-4 text-right text-slate-500 whitespace-nowrap hidden sm:table-cell">
                  {formatShortDate(official.asOfDate)}
                </td>
              </tr>

              <tr className="hover:bg-slate-50/80 transition-colors">
                <td className="py-2 sm:py-2.5 pl-2 sm:pl-4 pr-1 sm:pr-1.5 font-sans">
                  <div className="font-semibold text-slate-900 leading-snug">
                    Parallel Market (Lagos BDC / Street)
                  </div>
                </td>
                <td className="py-2 sm:py-2.5 px-1 sm:px-1.5 text-right font-semibold text-slate-900 whitespace-nowrap">
                  {formatFxRate(parallel.bid)}
                </td>
                <td className="py-2 sm:py-2.5 px-1 sm:px-1.5 text-right font-semibold text-slate-900 whitespace-nowrap">
                  {formatFxRate(parallel.offer)}
                </td>
                <td className="py-2 sm:py-2.5 px-1 sm:px-1.5 text-right text-slate-600 whitespace-nowrap">
                  ₦{parallel.spread.toFixed(2)}
                </td>
                <td className="py-2 sm:py-2.5 pl-1.5 pr-2.5 sm:pr-4 text-right text-slate-500 whitespace-nowrap hidden sm:table-cell">
                  {formatShortDate(parallel.asOfDate)}
                </td>
              </tr>

              <tr className="bg-amber-50/35">
                <td className="py-2 sm:py-2.5 pl-2 sm:pl-4 pr-1 sm:pr-1.5 font-sans">
                  <div className="font-semibold text-amber-900 leading-snug">
                    Parallel vs Official Premium
                  </div>
                </td>
                <td className="py-2 sm:py-2.5 px-1 sm:px-1.5 text-right font-semibold text-amber-800 whitespace-nowrap">
                  +₦{premium.bidGapNaira.toFixed(2)}
                </td>
                <td className="py-2 sm:py-2.5 px-1 sm:px-1.5 text-right font-semibold text-amber-800 whitespace-nowrap">
                  +₦{premium.offerGapNaira.toFixed(2)}
                </td>
                <td className="py-2 sm:py-2.5 px-1 sm:px-1.5 text-right font-semibold text-amber-800 whitespace-nowrap">
                  +{premium.midGapPct.toFixed(2)}%
                </td>
                <td className="py-2 sm:py-2.5 pl-1.5 pr-2.5 sm:pr-4 text-right text-slate-500 whitespace-nowrap hidden sm:table-cell">
                  Spread
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </article>

      {/* Recent Official Spot Close History Table */}
      <article className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200 flex items-baseline justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-900">
            Recent Official Spot Close History (CBN USD/NGN)
          </h3>
          <span className="text-[11px] text-slate-500 tabular-nums">
            Last {history.length} trading sessions
          </span>
        </div>

        <div className="w-full">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[8.5px] sm:text-[10.5px] font-semibold uppercase tracking-normal sm:tracking-wider text-slate-500">
                <th className="py-2 pl-2 sm:pl-4 pr-1 sm:pr-1.5 whitespace-nowrap">Date</th>
                <th className="py-2 px-1 sm:px-1.5 text-right whitespace-nowrap">Bid (₦/$)</th>
                <th className="py-2 px-1 sm:px-1.5 text-right whitespace-nowrap">Offer (₦/$)</th>
                <th className="py-2 pl-1 sm:pl-1.5 pr-2 sm:pr-4 text-right whitespace-nowrap">
                  Daily Chg
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[9px] sm:text-[11px] lg:text-xs font-mono tabular-nums tracking-[-0.015em] sm:tracking-normal">
              {history.map((row) => (
                <tr key={row.date} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-2 pl-2 sm:pl-4 pr-1 sm:pr-1.5 whitespace-nowrap">
                    <span className="font-semibold text-slate-900">
                      {formatShortDate(row.date)}
                    </span>
                    <span className="ml-1 sm:ml-1.5 font-sans text-[8.5px] sm:text-[10px] text-slate-500">
                      {getWeekdayShort(row.date)}
                    </span>
                  </td>
                  <td className="py-2 px-1 sm:px-1.5 text-right font-semibold text-slate-900 whitespace-nowrap">
                    {formatFxRate(row.bid)}
                  </td>
                  <td className="py-2 px-1 sm:px-1.5 text-right font-semibold text-slate-900 whitespace-nowrap">
                    {formatFxRate(row.offer)}
                  </td>
                  <td className="py-2 pl-1 sm:pl-1.5 pr-2 sm:pr-4 text-right whitespace-nowrap">
                    {formatFxDelta(row.changeNaira, row.changePct)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50/40 text-[11px] text-slate-500 leading-relaxed">
          During Lagos trading hours prior to official close publication, the top-left card streams
          Indicative Intraday USD/NGN spot moves (refreshing every 60s) and automatically reverts
          to the Official Spot Close Bid/Offer once CBN publishes the day&apos;s closing rate.
          Parallel market Bid/Offer reflects prevailing Lagos BDC / open-market quotes.
        </div>
      </article>
    </div>
  );
}
