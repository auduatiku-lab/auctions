import { useEffect, useMemo, useState } from 'react';
import type { EurobondMarketApiResponse, EurobondQuote } from '../types/auction';
import { formatDate } from '../utils/formatters';

interface EurobondsSecondaryMarketViewProps {
  data: EurobondMarketApiResponse | null;
  isLoading: boolean;
  tickDirections: Record<string, 'up' | 'down'>;
  lastTickAt: string | null;
  onVisibleIsinsChange?: (isins: string[]) => void;
}

type IssuerFilter = 'ALL' | 'Sovereign' | 'CORP_BANK' | 'Supranational';
type CurrencyFilter = 'ALL' | 'USD' | 'EUR';
type SortKey = 'default' | 'maturity' | 'price' | 'yield' | 'change' | 'outstanding';

const PRIMARY_COUNTRIES = [
  'Nigeria',
  'South Africa',
  'Kenya',
  'Angola',
  'Ivory Coast',
  'Ghana',
  'Senegal',
  'Benin',
  'Gabon',
  'Cameroon',
] as const;

function formatCompactSize(amountMn: number | null, currency: 'USD' | 'EUR'): string {
  if (amountMn === null || !Number.isFinite(amountMn) || amountMn <= 0) return '—';
  const sym = currency === 'EUR' ? '€' : '$';
  if (amountMn >= 1000) {
    return `${sym}${(amountMn / 1000).toFixed(2)}B`;
  }
  return `${sym}${Math.round(amountMn)}M`;
}

function formatMaturityShort(isoDate: string): string {
  if (!isoDate || isoDate.startsWith('2099')) return 'Perp';
  const [y, m] = isoDate.split('-').map(Number);
  if (!y || !m) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, 1));
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

function formatLagosTime(isoString: string | null): string {
  if (!isoString) return '';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Africa/Lagos',
    hour12: false,
  }).format(dt);
}

function shortenVenue(exchangeName: string): string {
  if (!exchangeName) return 'OTC';
  if (/stuttgart/i.test(exchangeName)) return 'Stuttgart FX+';
  if (/baader/i.test(exchangeName)) return 'Baader';
  if (/frankfurt/i.test(exchangeName)) return 'Frankfurt';
  if (/düsseldorf|dusseldorf/i.test(exchangeName)) return 'Düsseldorf';
  if (/otc/i.test(exchangeName)) return 'OTC';
  return exchangeName;
}

function renderPriceChange(chg: number | null) {
  if (chg === null || !Number.isFinite(chg)) {
    return <span className="text-slate-400">—</span>;
  }
  const color =
    chg > 0
      ? 'text-emerald-700 font-semibold'
      : chg < 0
      ? 'text-rose-700 font-semibold'
      : 'text-slate-500';
  const sign = chg > 0 ? '+' : '';
  return (
    <span className={color}>
      {sign}
      {chg.toFixed(2)}
    </span>
  );
}

export function EurobondsSecondaryMarketView({
  data,
  isLoading,
  tickDirections,
  lastTickAt,
  onVisibleIsinsChange,
}: EurobondsSecondaryMarketViewProps) {
  const [countryFilter, setCountryFilter] = useState<string>('ALL');
  const [issuerFilter, setIssuerFilter] = useState<IssuerFilter>('ALL');
  const [currencyFilter, setCurrencyFilter] = useState<CurrencyFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('default');
  const [sortAsc, setSortAsc] = useState<boolean>(true);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(key === 'maturity');
    }
  };

  const countryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    let otherCount = 0;
    const primarySet = new Set<string>(PRIMARY_COUNTRIES);
    for (const bond of data?.bonds ?? []) {
      if (bond.country === 'Supranational') continue;
      if (primarySet.has(bond.country)) {
        counts.set(bond.country, (counts.get(bond.country) ?? 0) + 1);
      } else {
        otherCount += 1;
      }
    }
    return { counts, otherCount };
  }, [data]);

  const issuerCounts = useMemo(() => {
    const bonds = data?.bonds ?? [];
    let sov = 0;
    let corpBank = 0;
    let supra = 0;
    for (const b of bonds) {
      if (b.issuerType === 'Sovereign' || b.issuerType === 'Domestic USD') sov += 1;
      else if (b.issuerType === 'Supranational') supra += 1;
      else corpBank += 1;
    }
    return { all: bonds.length, sov, corpBank, supra };
  }, [data]);

  const rows = useMemo<EurobondQuote[]>(() => {
    if (!data) return [];
    const primarySet = new Set<string>(PRIMARY_COUNTRIES);
    const q = searchQuery.trim().toLowerCase();

    const filtered = data.bonds.filter((bond) => {
      if (issuerFilter === 'Sovereign') {
        if (bond.issuerType !== 'Sovereign' && bond.issuerType !== 'Domestic USD') return false;
      } else if (issuerFilter === 'CORP_BANK') {
        if (
          bond.issuerType === 'Sovereign' ||
          bond.issuerType === 'Domestic USD' ||
          bond.issuerType === 'Supranational'
        ) {
          return false;
        }
      } else if (issuerFilter === 'Supranational') {
        if (bond.issuerType !== 'Supranational') return false;
      }

      if (currencyFilter !== 'ALL' && bond.currency !== currencyFilter) return false;

      if (countryFilter === 'OTHER_SSA') {
        if (primarySet.has(bond.country) || bond.country === 'Supranational') return false;
      } else if (countryFilter !== 'ALL') {
        if (bond.country !== countryFilter) return false;
      }

      if (q) {
        const hay = `${bond.name} ${bond.country} ${bond.issuer} ${bond.isin} ${bond.maturityDate} ${bond.currency}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    if (sortKey === 'default') return filtered;

    const dir = sortAsc ? 1 : -1;
    return [...filtered].sort((a, b) => {
      switch (sortKey) {
        case 'maturity':
          return dir * a.maturityDate.localeCompare(b.maturityDate);
        case 'price':
          return dir * (a.midPrice - b.midPrice);
        case 'yield':
          return dir * ((a.midYield ?? 999) - (b.midYield ?? 999));
        case 'change':
          return dir * ((a.changePrice ?? -999) - (b.changePrice ?? -999));
        case 'outstanding':
          return dir * ((a.amountOutstandingMn ?? 0) - (b.amountOutstandingMn ?? 0));
        default:
          return 0;
      }
    });
  }, [data, countryFilter, issuerFilter, currencyFilter, searchQuery, sortKey, sortAsc]);

  // Report currently visible exchange-streamable ISINs to parent so browser live ticks prioritize visible rows
  const visibleStreamKey = useMemo(
    () =>
      rows
        .filter((b) => Boolean(b.onvistaId))
        .slice(0, 24)
        .map((b) => b.isin)
        .join(','),
    [rows]
  );

  useEffect(() => {
    if (!onVisibleIsinsChange) return;
    const list = visibleStreamKey ? visibleStreamKey.split(',') : [];
    onVisibleIsinsChange(list);
  }, [visibleStreamKey, onVisibleIsinsChange]);

  if (isLoading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg px-6 py-12 text-center text-xs text-slate-500">
        Loading live Sub-Saharan Africa (SSA) Eurobond secondary market quotes...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg px-6 py-12 text-center text-xs text-slate-500">
        SSA Eurobond secondary market quotes are temporarily unavailable and will retry
        automatically.
      </div>
    );
  }

  const tickTimeLabel = formatLagosTime(lastTickAt ?? data.fetchedAt);
  const sortArrow = (key: SortKey) => {
    if (sortKey !== key) return '';
    return sortAsc ? ' ▲' : ' ▼';
  };

  return (
    <article className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      {/* Compact Header, Search, Currency & Issuer Filter Bar */}
      <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200 bg-slate-50/50 space-y-2 text-[11px] text-slate-600">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
            <span className="font-sans font-semibold text-slate-900 inline-flex items-center gap-1.5">
              <span
                className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse shrink-0"
                aria-hidden="true"
              />
              SSA Eurobonds: {formatDate(data.asOfDate)}
            </span>
            {tickTimeLabel && (
              <span className="text-slate-500">
                Streamed {tickTimeLabel} WAT
              </span>
            )}
            <span className="text-slate-400">
              {rows.length} of {data.bonds.length} issues
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search country, coupon, ISIN..."
              aria-label="Search SSA Eurobonds"
              className="w-44 sm:w-52 px-2.5 py-1 text-[11px] bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-emerald-700 focus:border-emerald-700"
            />

            <div
              role="group"
              aria-label="Filter Eurobond currency"
              className="inline-flex items-center p-0.5 bg-slate-200/70 rounded-md shrink-0"
            >
              {(['ALL', 'USD', 'EUR'] as const).map((ccy) => (
                <button
                  key={ccy}
                  type="button"
                  onClick={() => setCurrencyFilter(ccy)}
                  className={`px-2 py-0.5 text-[10.5px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    currencyFilter === ccy
                      ? 'bg-white text-slate-900 shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {ccy === 'ALL' ? 'All CCY' : ccy}
                </button>
              ))}
            </div>

            <div
              role="group"
              aria-label="Filter Eurobond issuer type"
              className="inline-flex items-center p-0.5 bg-slate-200/70 rounded-md shrink-0"
            >
              {(
                [
                  { label: `All (${issuerCounts.all})`, value: 'ALL' },
                  { label: `Sov (${issuerCounts.sov})`, value: 'Sovereign' },
                  { label: `Corp/Bank (${issuerCounts.corpBank})`, value: 'CORP_BANK' },
                  { label: `Supra (${issuerCounts.supra})`, value: 'Supranational' },
                ] as const
              ).map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => setIssuerFilter(item.value)}
                  className={`px-2 py-0.5 text-[10.5px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    issuerFilter === item.value
                      ? 'bg-white text-slate-900 shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* SSA Country Quick-Filter Row */}
        <div
          role="group"
          aria-label="Filter by SSA country"
          className="flex flex-wrap items-center gap-1 pt-0.5"
        >
          <button
            type="button"
            onClick={() => setCountryFilter('ALL')}
            className={`px-2 py-0.5 text-[10.5px] rounded border transition-colors cursor-pointer whitespace-nowrap ${
              countryFilter === 'ALL'
                ? 'bg-slate-900 border-slate-900 text-white font-semibold'
                : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300 hover:text-slate-900'
            }`}
          >
            All SSA
          </button>
          {PRIMARY_COUNTRIES.map((country) => {
            const count = countryCounts.counts.get(country) ?? 0;
            if (count === 0) return null;
            const active = countryFilter === country;
            return (
              <button
                key={country}
                type="button"
                onClick={() => setCountryFilter(country)}
                className={`px-2 py-0.5 text-[10.5px] rounded border transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-emerald-800 border-emerald-800 text-white font-semibold'
                    : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300 hover:text-slate-900'
                }`}
              >
                {country}{' '}
                <span className={active ? 'text-emerald-200' : 'text-slate-400'}>
                  {count}
                </span>
              </button>
            );
          })}
          {countryCounts.otherCount > 0 && (
            <button
              type="button"
              onClick={() => setCountryFilter('OTHER_SSA')}
              className={`px-2 py-0.5 text-[10.5px] rounded border transition-colors cursor-pointer whitespace-nowrap ${
                countryFilter === 'OTHER_SSA'
                  ? 'bg-emerald-800 border-emerald-800 text-white font-semibold'
                  : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300 hover:text-slate-900'
              }`}
            >
              Other SSA{' '}
              <span
                className={
                  countryFilter === 'OTHER_SSA' ? 'text-emerald-200' : 'text-slate-400'
                }
              >
                {countryCounts.otherCount}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Zero-Scroll Live Streaming SSA Eurobonds Board */}
      <div className="w-full">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-[8px] sm:text-[10.5px] font-semibold uppercase leading-tight tracking-normal sm:tracking-wider text-slate-500">
              <th className="py-2 pl-1.5 sm:pl-4 pr-1 sm:pr-1.5">
                <button
                  type="button"
                  onClick={() => handleSort('maturity')}
                  className="hover:text-slate-900 cursor-pointer uppercase"
                >
                  Security{sortArrow('maturity')}
                </button>
              </th>
              <th className="py-2 px-0.5 sm:px-1.5 text-right sm:whitespace-nowrap">
                Bid / Ask Px
              </th>
              <th className="py-2 px-0.5 sm:px-1.5 text-right sm:whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('price')}
                  className="hover:text-slate-900 cursor-pointer uppercase"
                >
                  Mid / Last{sortArrow('price')}
                </button>
              </th>
              <th className="py-2 px-0.5 sm:px-1.5 text-right sm:whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('yield')}
                  className="hover:text-slate-900 cursor-pointer uppercase"
                >
                  Bid / Ask Yld{sortArrow('yield')}
                </button>
              </th>
              <th className="py-2 px-0.5 sm:px-1.5 text-right whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('change')}
                  className="hover:text-slate-900 cursor-pointer uppercase"
                >
                  1D Chg{sortArrow('change')}
                </button>
              </th>
              <th className="py-2 pl-0.5 sm:pl-1.5 pr-1.5 sm:pr-4 text-right sm:whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('outstanding')}
                  className="hover:text-slate-900 cursor-pointer uppercase"
                >
                  Outst.{sortArrow('outstanding')}
                </button>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-[8.5px] sm:text-[11px] lg:text-xs tracking-[-0.02em] sm:tracking-normal">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 px-4 text-center text-xs text-slate-500">
                  No SSA Eurobonds match the selected filter.
                </td>
              </tr>
            ) : (
              rows.map((bond) => {
                const tick = tickDirections[bond.isin];
                const rowHighlight =
                  tick === 'up'
                    ? 'bg-emerald-50/70'
                    : tick === 'down'
                    ? 'bg-rose-50/70'
                    : '';
                const priceFlash =
                  tick === 'up'
                    ? 'text-emerald-800'
                    : tick === 'down'
                    ? 'text-rose-800'
                    : 'text-slate-900';

                const issuerClass =
                  bond.country === 'Nigeria' && bond.issuerType === 'Sovereign'
                    ? 'text-emerald-800 font-semibold'
                    : bond.issuerType === 'Sovereign'
                    ? 'text-blue-900 font-semibold'
                    : bond.issuerType === 'Supranational'
                    ? 'text-indigo-800 font-semibold'
                    : 'text-slate-600 font-semibold';

                const displayPrice = bond.lastPrice ?? bond.midPrice;

                return (
                  <tr
                    key={bond.id}
                    className={`hover:bg-slate-50/80 transition-colors duration-300 ${rowHighlight}`}
                  >
                    <td className="py-2 pl-1.5 sm:pl-4 pr-1 sm:pr-1.5 align-top min-w-0">
                      <div className="font-semibold text-slate-900 leading-snug break-words flex flex-wrap items-baseline gap-x-1.5">
                        <span>{bond.name}</span>
                        <span className="text-[7.5px] sm:text-[9.5px] font-mono font-medium text-slate-500">
                          {bond.currency}
                        </span>
                      </div>
                      <div className="text-[7.5px] sm:text-[10px] text-slate-500 flex flex-wrap items-center gap-x-1 sm:gap-x-1.5 mt-0.5">
                        <span className={issuerClass}>{bond.country}</span>
                        <span className="font-mono tabular-nums text-slate-400 hidden sm:inline">
                          {bond.isin}
                        </span>
                        <span className="font-mono tabular-nums">
                          {bond.maturityDate.startsWith('2099')
                            ? 'Perp'
                            : `${bond.yearsToMaturity.toFixed(1)}Y`}
                        </span>
                        <span className="text-slate-400">
                          · {shortenVenue(bond.exchangeName)}
                        </span>
                      </div>
                    </td>

                    <td className="py-2 px-0.5 sm:px-1.5 align-top text-right font-mono tabular-nums text-slate-700 whitespace-nowrap leading-tight">
                      <span className="block sm:inline">{bond.bidPrice.toFixed(2)}</span>
                      <span className="hidden sm:inline text-slate-400"> / </span>
                      <span className="block sm:inline text-slate-500 sm:text-slate-700">
                        {bond.askPrice.toFixed(2)}
                      </span>
                    </td>

                    <td
                      className={`py-2 px-0.5 sm:px-1.5 align-top text-right font-mono tabular-nums font-bold whitespace-nowrap transition-colors ${priceFlash}`}
                    >
                      <div>{displayPrice.toFixed(2)}</div>
                      {bond.lastPrice !== null &&
                        Math.abs(bond.lastPrice - bond.midPrice) >= 0.05 && (
                          <div className="text-[7.5px] sm:text-[9.5px] font-normal text-slate-400">
                            Mid {bond.midPrice.toFixed(2)}
                          </div>
                        )}
                    </td>

                    <td className="py-2 px-0.5 sm:px-1.5 align-top text-right font-mono tabular-nums whitespace-nowrap leading-tight">
                      {bond.bidYield !== null && bond.askYield !== null ? (
                        <>
                          <span className="block sm:inline font-semibold text-slate-900">
                            {bond.bidYield.toFixed(2)}%
                          </span>
                          <span className="hidden sm:inline text-slate-400"> / </span>
                          <span className="block sm:inline text-slate-500 sm:text-slate-700">
                            {bond.askYield.toFixed(2)}%
                          </span>
                        </>
                      ) : bond.midYield !== null ? (
                        <span className="font-semibold text-slate-900">
                          {bond.midYield.toFixed(2)}%
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    <td className="py-2 px-0.5 sm:px-1.5 align-top text-right font-mono tabular-nums whitespace-nowrap">
                      <div>{renderPriceChange(bond.changePrice)}</div>
                      {bond.spreadBps !== null && bond.spreadBps > 0 && bond.spreadBps < 5000 && (
                        <div className="text-[7.5px] sm:text-[9.5px] text-slate-400">
                          +{bond.spreadBps} bps
                        </div>
                      )}
                    </td>

                    <td className="py-2 pl-0.5 sm:pl-1.5 pr-1.5 sm:pr-4 align-top text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="text-slate-700">
                        {formatCompactSize(bond.amountOutstandingMn, bond.currency)}
                      </div>
                      <div className="text-[7.5px] sm:text-[9.5px] text-slate-400">
                        {formatMaturityShort(bond.maturityDate)}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Transparent Live Data Source Footnote */}
      <div className="px-3.5 sm:px-4 py-2.5 border-t border-slate-200 bg-slate-50/40 text-[11px] text-slate-500 leading-relaxed">
        Streaming clean prices, two-way Bid / Ask quotes, yields to maturity, and benchmark
        spreads across Sub-Saharan African sovereign, corporate, bank, and supranational Eurobonds
        combine real-time European exchange quotes (Stuttgart FXplus, Frankfurt, Baader Trading,
        Düsseldorf) with African Eurobond OTC composite pricing. Quotes stream automatically every
        25 seconds while viewing this tab.
      </div>
    </article>
  );
}
