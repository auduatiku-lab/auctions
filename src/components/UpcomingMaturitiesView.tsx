import type {
  MarketEventCategory,
  MaturitiesApiResponse,
  MaturityBasis,
  MaturityCategory,
  UpcomingMarketEvent,
  UpcomingMaturityEvent,
} from '../types/auction';
import {
  formatCompactNairaBn,
  formatNairaBn,
  formatShortDate,
} from '../utils/formatters';

interface UpcomingMaturitiesViewProps {
  data: MaturitiesApiResponse | null;
  isLoading: boolean;
}

type MergedRow =
  | { kind: 'maturity'; date: string; inWindow: true; item: UpcomingMaturityEvent }
  | { kind: 'market'; date: string; inWindow: boolean; item: UpcomingMarketEvent };

function getWeekdayShort(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  if (!year || !month || !day) return '';
  const date = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(date);
}

function getCategoryMeta(category: MaturityCategory): { label: string; className: string } {
  switch (category) {
    case 'NTB':
      return { label: 'NTB', className: 'text-emerald-800 font-semibold' };
    case 'OMO':
      return { label: 'OMO', className: 'text-amber-800 font-semibold' };
    case 'COUPON':
      return { label: 'Coupon', className: 'text-blue-900 font-semibold' };
    case 'SUKUK':
      return { label: 'Sukuk', className: 'text-teal-800 font-semibold' };
    case 'GREEN':
      return { label: 'Green', className: 'text-emerald-700 font-semibold' };
    case 'FGNSB':
      return { label: 'FGNSB', className: 'text-indigo-800 font-semibold' };
    case 'FAAC':
      return { label: 'FAAC', className: 'text-slate-800 font-semibold' };
    case 'TSA':
      return { label: 'TSA', className: 'text-slate-700 font-semibold' };
    case 'CRR':
      return { label: 'CRR', className: 'text-slate-600 font-semibold' };
    case 'CP':
      return { label: 'CP / Corp', className: 'text-violet-800 font-semibold' };
    case 'SWAP':
      return { label: 'CBN Swap', className: 'text-sky-800 font-semibold' };
  }
}

function getMarketEventCategoryMeta(
  category: MarketEventCategory
): { label: string; className: string } {
  switch (category) {
    case 'CPI':
      return { label: 'CPI', className: 'text-rose-700 font-semibold' };
    case 'GDP':
      return { label: 'GDP', className: 'text-blue-800 font-semibold' };
    case 'MPC':
      return { label: 'MPC', className: 'text-amber-800 font-semibold' };
    case 'PMI':
      return { label: 'PMI', className: 'text-teal-700 font-semibold' };
    case 'TRADE':
      return { label: 'NBS', className: 'text-indigo-700 font-semibold' };
    case 'AUCTION':
      return { label: 'Auction', className: 'text-emerald-800 font-semibold' };
    case 'POLITICAL':
      return { label: 'Election', className: 'text-violet-800 font-semibold' };
    case 'HOLIDAY':
      return { label: 'Holiday', className: 'text-slate-500 font-semibold' };
  }
}

function renderBasis(basis: MaturityBasis) {
  switch (basis) {
    case 'confirmed':
      return <span className="text-emerald-700 font-semibold">Confirmed</span>;
    case 'scheduled':
      return <span className="text-slate-700 font-medium">Scheduled</span>;
    case 'estimate':
      return <span className="text-amber-700 font-semibold">Estimate</span>;
  }
}

export function UpcomingMaturitiesView({
  data,
  isLoading,
}: UpcomingMaturitiesViewProps) {
  if (isLoading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg px-6 py-12 text-center text-xs text-slate-500">
        Loading rolling 8-week maturities, system inflows, and Nigerian market events...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg px-6 py-12 text-center text-xs text-slate-500">
        Upcoming maturities data is temporarily unavailable and will retry automatically.
      </div>
    );
  }

  const maturityRows: MergedRow[] = data.events.map((item) => ({
    kind: 'maturity',
    date: item.date,
    inWindow: true,
    item,
  }));

  const marketRows: MergedRow[] = (data.marketEvents ?? [])
    .filter((item) => item.inMaturityWindow)
    .map((item) => ({
      kind: 'market',
      date: item.date,
      inWindow: true,
      item,
    }));

  const mergedRows = [...maturityRows, ...marketRows].sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    // On the same date, list cash maturities/inflows first (largest first), then market events
    if (a.kind !== b.kind) return a.kind === 'maturity' ? -1 : 1;
    if (a.kind === 'maturity' && b.kind === 'maturity') {
      return b.item.amountBn - a.item.amountBn;
    }
    return 0;
  });

  return (
    <article className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      {/* Unified Zero-Scroll Chronological Maturities, Inflows & Market Events Table */}
      <div className="w-full">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-[8.5px] sm:text-[10.5px] font-semibold uppercase tracking-normal sm:tracking-wider text-slate-500">
              <th className="py-2 pl-1.5 sm:pl-4 pr-1 sm:pr-1.5 whitespace-nowrap">Date</th>
              <th className="py-2 px-1 sm:px-1.5 whitespace-nowrap">Type</th>
              <th className="py-2 px-1 sm:px-1.5">Maturity / Inflow &amp; Event</th>
              <th className="py-2 px-1 sm:px-1.5 text-right whitespace-nowrap">Expected</th>
              <th className="py-2 pl-1 sm:pl-1.5 pr-1.5 sm:pr-4 text-right whitespace-nowrap">
                Basis
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-[9px] sm:text-[11px] lg:text-xs tracking-[-0.015em] sm:tracking-normal">
            {mergedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  className="py-10 px-4 text-center text-xs text-slate-500"
                >
                  No upcoming inflows or market events scheduled.
                </td>
              </tr>
            ) : (
              mergedRows.map((row) => {

                if (row.kind === 'maturity') {
                  const event = row.item;
                  const catMeta = getCategoryMeta(event.category);
                  const isEstimate = event.basis === 'estimate';
                  return (
                    <tr
                      key={event.id}
                      className={
                        isEstimate
                          ? 'bg-amber-50/25 hover:bg-amber-50/50 transition-colors'
                          : 'hover:bg-slate-50/80 transition-colors'
                      }
                    >
                      <td className="py-2 sm:py-2.5 pl-1.5 sm:pl-4 pr-1 sm:pr-1.5 align-top whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900 tabular-nums">
                          {formatShortDate(event.date)}
                        </div>
                        <div className="text-[8.5px] sm:text-[10.5px] text-slate-500">
                          {getWeekdayShort(event.date)}
                        </div>
                      </td>

                      <td className="py-2 sm:py-2.5 px-1 sm:px-1.5 align-top whitespace-nowrap">
                        <span className={catMeta.className}>{catMeta.label}</span>
                      </td>

                      <td className="py-2 sm:py-2.5 px-1 sm:px-1.5 align-top min-w-0">
                        <div className="font-semibold text-slate-900 leading-snug break-words">
                          {event.title}
                        </div>
                        <div className="text-[8.5px] sm:text-[11px] text-slate-500 leading-snug mt-0.5 break-words">
                          {event.subtitle}
                        </div>
                      </td>

                      <td className="py-2 sm:py-2.5 px-1 sm:px-1.5 align-top text-right whitespace-nowrap">
                        {event.amountBn > 0 ? (
                          <>
                            <div className="font-mono font-bold text-slate-900 tabular-nums">
                              {isEstimate ? '~' : ''}
                              {formatCompactNairaBn(event.amountBn)}
                            </div>
                            {event.amountRangeLabel && (
                              <div className="text-[8px] sm:text-[10px] text-slate-500 font-mono tabular-nums mt-0.5">
                                {event.amountRangeLabel}
                              </div>
                            )}
                          </>
                        ) : (
                          <div className="font-sans font-medium text-slate-500">
                            {event.amountRangeLabel ?? 'Undisclosed'}
                          </div>
                        )}
                      </td>

                      <td className="py-2 sm:py-2.5 pl-1 sm:pl-1.5 pr-1.5 sm:pr-4 align-top text-right whitespace-nowrap text-[8.5px] sm:text-[11px]">
                        {renderBasis(event.basis)}
                      </td>
                    </tr>
                  );
                }

                const ev = row.item;
                const catMeta = getMarketEventCategoryMeta(ev.category);
                const isKeyMacro =
                  ev.category === 'CPI' || ev.category === 'GDP' || ev.category === 'MPC';

                return (
                  <tr
                    key={ev.id}
                    className={
                      isKeyMacro
                        ? 'bg-slate-50/90 hover:bg-slate-100/80 transition-colors'
                        : 'bg-slate-50/45 hover:bg-slate-100/60 transition-colors'
                    }
                  >
                      <td className="py-2 sm:py-2.5 pl-1.5 sm:pl-4 pr-1 sm:pr-1.5 align-top whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900 tabular-nums">
                          {ev.dateLabel ?? formatShortDate(ev.date)}
                        </div>
                        <div className="text-[8.5px] sm:text-[10.5px] text-slate-500">
                          {getWeekdayShort(ev.date)}
                        </div>
                      </td>

                      <td className="py-2 sm:py-2.5 px-1 sm:px-1.5 align-top whitespace-nowrap">
                        <span className={catMeta.className}>{catMeta.label}</span>
                      </td>

                      <td className="py-2 sm:py-2.5 px-1 sm:px-1.5 align-top min-w-0">
                        <div className="font-semibold text-slate-900 leading-snug break-words">
                          {ev.title}
                        </div>
                        <div className="text-[8.5px] sm:text-[11px] text-slate-500 leading-snug mt-0.5 break-words">
                          {ev.subtitle}
                        </div>
                      </td>

                      <td className="py-2 sm:py-2.5 px-1 sm:px-1.5 align-top text-right whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-700 tabular-nums">
                          {ev.metricLabel ?? '—'}
                        </div>
                      </td>

                      <td className="py-2 sm:py-2.5 pl-1 sm:pl-1.5 pr-1.5 sm:pr-4 align-top text-right whitespace-nowrap text-[8.5px] sm:text-[11px]">
                        {renderBasis(ev.basis)}
                      </td>
                    </tr>
                );
              })
            )}
          </tbody>
          {data.events.length > 0 && (
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50 font-mono text-[9px] sm:text-[11px] lg:text-xs font-bold text-slate-900 tabular-nums">
                <td
                  colSpan={3}
                  className="py-2 sm:py-2.5 pl-1.5 sm:pl-4 pr-1 sm:pr-1.5 font-sans text-[8.5px] sm:text-[11px] uppercase tracking-normal sm:tracking-wider text-slate-600"
                >
                  8-Week Inflow Total
                  <span className="ml-1.5 sm:ml-2 font-mono font-normal normal-case tracking-normal text-slate-500">
                    ({data.events.length} {data.events.length === 1 ? 'inflow' : 'inflows'})
                  </span>
                </td>
                <td className="py-2 sm:py-2.5 px-1 sm:px-1.5 text-right whitespace-nowrap">
                  {formatNairaBn(data.totals.allBn)}
                </td>
                <td className="py-2 sm:py-2.5 pl-1 sm:pl-1.5 pr-1.5 sm:pr-4 text-right font-sans text-[8.5px] sm:text-[11px] font-medium text-slate-500 whitespace-nowrap">
                  {data.totals.estimatedBn > 0
                    ? `${formatCompactNairaBn(data.totals.confirmedBn)} fixed`
                    : 'All fixed'}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Methodology Footnote */}
      <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50/40 text-[11px] text-slate-500 leading-relaxed">
        Rolling 8-week (56-day) schedule auto-updates daily. Confirmed NTB and OMO maturities sync live from CBN
        primary market records; scheduled FGN Bond coupons, Sovereign Sukuk rentals, and FGN Green
        Bond coupons reflect DMO outstanding balances shifted for Nigerian weekends and public
        holidays; FAAC, FGNSB, TSA, CRR, CP/state bond, and CBN FX swap/repo reflows are estimated
        banking-system inflow windows. Merged chronologically with major Nigerian market dates (NBS
        Inflation/CPI, Real GDP, CBN MPC decisions, Stanbic IBTC &amp; CBN PMI, Capital Importation
        &amp; Foreign Trade, DMO/CBN calendars, INEC elections, and market holidays).
      </div>
    </article>
  );
}
