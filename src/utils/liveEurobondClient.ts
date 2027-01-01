import { FALLBACK_EUROBONDS_SNAPSHOT } from '../data/fallbackEurobonds';
import type { EurobondMarketApiResponse, EurobondQuote } from '../types/auction';

const EUROBOND_CACHE_KEY = 'ssa_eurobonds_live_cache_v1';

function roundTo(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function loadCachedEurobondsSnapshot(): EurobondMarketApiResponse | null {
  try {
    const raw = window.localStorage.getItem(EUROBOND_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as EurobondMarketApiResponse;
    if (!parsed || !Array.isArray(parsed.bonds) || parsed.bonds.length === 0) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveCachedEurobondsSnapshot(data: EurobondMarketApiResponse): void {
  try {
    if (!data || !Array.isArray(data.bonds) || data.bonds.length === 0) return;
    window.localStorage.setItem(EUROBOND_CACHE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function getInitialEurobondsSnapshot(): EurobondMarketApiResponse {
  const cached = loadCachedEurobondsSnapshot();
  if (!cached) return FALLBACK_EUROBONDS_SNAPSHOT;

  const cachedDate = cached.asOfDate ?? '';
  const fallbackDate = FALLBACK_EUROBONDS_SNAPSHOT.asOfDate ?? '';
  if (cachedDate > fallbackDate) return cached;
  if (
    cachedDate === fallbackDate &&
    cached.fetchedAt > FALLBACK_EUROBONDS_SNAPSHOT.fetchedAt &&
    cached.bonds.length >= FALLBACK_EUROBONDS_SNAPSHOT.bonds.length
  ) {
    return cached;
  }
  return FALLBACK_EUROBONDS_SNAPSHOT;
}

interface OnvistaSnapshotPayload {
  quote?: {
    bid?: number;
    ask?: number;
    last?: number;
    previousLast?: number;
    performance?: number;
    datetimeLast?: string;
    market?: {
      name?: string;
    };
  };
  quoteList?: {
    list?: Array<{
      bid?: number;
      ask?: number;
      last?: number;
      previousLast?: number;
      performance?: number;
      datetimeLast?: string;
      codeQualityPrice?: string;
      market?: {
        name?: string;
      };
    }>;
  };
  bondsFigures?: {
    yieldToMaturity?: number;
    spread?: number;
    nameSpreadBenchmark?: string;
  };
}

function pickBestOnvistaQuote(snap: OnvistaSnapshotPayload) {
  const list = snap.quoteList?.list ?? [];
  const candidates = [snap.quote, ...list].filter(
    (q): q is NonNullable<OnvistaSnapshotPayload['quote']> =>
      Boolean(q && typeof q.last === 'number' && Number.isFinite(q.last) && q.last > 5 && q.last < 250)
  );
  if (candidates.length === 0) return null;

  // Prefer real-time quotes with the freshest timestamp
  candidates.sort((a, b) => {
    const tA = a.datetimeLast ? Date.parse(a.datetimeLast) : 0;
    const tB = b.datetimeLast ? Date.parse(b.datetimeLast) : 0;
    return tB - tA;
  });
  return candidates[0];
}

export function mergeOnvistaSnapshotIntoBond(
  bond: EurobondQuote,
  snap: OnvistaSnapshotPayload
): EurobondQuote {
  const best = pickBestOnvistaQuote(snap);
  const figs = snap.bondsFigures;
  if (!best && !figs) return bond;

  const spreadBps =
    typeof figs?.spread === 'number' && Number.isFinite(figs.spread)
      ? Math.round(figs.spread * 100)
      : bond.spreadBps;
  const spreadBenchmark = figs?.nameSpreadBenchmark || bond.spreadBenchmark;

  if (!best || typeof best.last !== 'number') {
    return {
      ...bond,
      spreadBps,
      spreadBenchmark,
    };
  }

  const exchTimeMs = best.datetimeLast ? Date.parse(best.datetimeLast) : 0;
  const currentTimeMs = bond.priceTime ? Date.parse(bond.priceTime) : 0;
  const exchDate = best.datetimeLast ? best.datetimeLast.slice(0, 10) : bond.priceDate;
  const exchangeIsFresher = Number.isFinite(exchTimeMs) && exchTimeMs > currentTimeMs;

  const nextLast = roundTo(best.last, 2);
  const exchangeName = best.market?.name || bond.exchangeName;

  if (!exchangeIsFresher) {
    // Keep the fresher OTC composite bid/ask/yields while refreshing exchange last, venue, and spread
    return {
      ...bond,
      lastPrice: nextLast,
      spreadBps,
      spreadBenchmark,
      exchangeName,
      quoteSource: 'Live Exchange',
    };
  }

  // Exchange quote is strictly newer (intraday live tick!) — update live clean prices, change & yields
  const hasTwoWay =
    typeof best.bid === 'number' &&
    typeof best.ask === 'number' &&
    Number.isFinite(best.bid) &&
    Number.isFinite(best.ask) &&
    best.ask >= best.bid;

  const halfSpread = Math.max(0.15, Math.min(0.6, (bond.askPrice - bond.bidPrice) / 2 || 0.25));
  const nextBid = hasTwoWay ? roundTo(best.bid!, 2) : roundTo(nextLast - halfSpread, 2);
  const nextAsk = hasTwoWay ? roundTo(best.ask!, 2) : roundTo(nextLast + halfSpread, 2);
  const nextMid = roundTo((nextBid + nextAsk) / 2, 2);

  const nextPrevClose =
    typeof best.previousLast === 'number' && Number.isFinite(best.previousLast)
      ? roundTo(best.previousLast, 2)
      : bond.prevClose;
  const nextChange =
    typeof best.performance === 'number' && Number.isFinite(best.performance)
      ? roundTo(best.performance, 2)
      : nextPrevClose !== null
      ? roundTo(nextLast - nextPrevClose, 2)
      : bond.changePrice;

  const ytm =
    typeof figs?.yieldToMaturity === 'number' &&
    Number.isFinite(figs.yieldToMaturity) &&
    figs.yieldToMaturity > 0 &&
    figs.yieldToMaturity < 80
      ? roundTo(figs.yieldToMaturity, 2)
      : bond.midYield;

  const halfYieldSpread =
    bond.bidYield !== null && bond.askYield !== null
      ? Math.max(0.05, Math.min(0.35, Math.abs(bond.bidYield - bond.askYield) / 2))
      : 0.08;

  return {
    ...bond,
    bidPrice: nextBid,
    askPrice: nextAsk,
    midPrice: nextMid,
    lastPrice: nextLast,
    bidYield: ytm !== null ? roundTo(ytm + halfYieldSpread, 2) : bond.bidYield,
    askYield: ytm !== null ? roundTo(Math.max(0, ytm - halfYieldSpread), 2) : bond.askYield,
    midYield: ytm,
    spreadBps,
    spreadBenchmark,
    changePrice: nextChange,
    prevClose: nextPrevClose,
    priceDate: exchDate,
    priceTime: best.datetimeLast || new Date().toISOString(),
    exchangeName,
    quoteSource: 'Live Exchange',
  };
}

/**
 * Fetches live real-time European exchange quotes (Stuttgart FXplus / Frankfurt / Baader / Düsseldorf)
 * directly in the browser via Onvista's CORS-enabled JSON API.
 * Used as a real-time browser streaming layer when deployed statically (or alongside backend SSE).
 */
export async function streamOnvistaTicksFromBrowser(
  current: EurobondMarketApiResponse,
  targetIsins: string[],
  maxBatch = 16
): Promise<{
  updated: EurobondMarketApiResponse;
  refreshedCount: number;
  changedIsins: Record<string, 'up' | 'down'>;
}> {
  const targetSet = new Set(targetIsins);
  const candidates = current.bonds
    .filter((b) => b.onvistaId && targetSet.has(b.isin))
    .slice(0, maxBatch);

  if (candidates.length === 0) {
    return { updated: current, refreshedCount: 0, changedIsins: {} };
  }

  const updatesByIsin = new Map<string, EurobondQuote>();
  const changedIsins: Record<string, 'up' | 'down'> = {};
  const concurrency = 6;

  for (let i = 0; i < candidates.length; i += concurrency) {
    const chunk = candidates.slice(i, i + concurrency);
    const settled = await Promise.allSettled(
      chunk.map(async (bond) => {
        const res = await fetch(
          `https://api.onvista.de/api/v1/bonds/${encodeURIComponent(bond.onvistaId!)}/snapshot`,
          {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(7000),
          }
        );
        if (!res.ok) return null;
        const snap = (await res.json()) as OnvistaSnapshotPayload;
        return { bond, merged: mergeOnvistaSnapshotIntoBond(bond, snap) };
      })
    );

    for (const item of settled) {
      if (item.status === 'fulfilled' && item.value) {
        const { bond, merged } = item.value;
        updatesByIsin.set(bond.isin, merged);
        const prevRef = bond.lastPrice ?? bond.midPrice;
        const nextRef = merged.lastPrice ?? merged.midPrice;
        if (nextRef > prevRef) {
          changedIsins[bond.isin] = 'up';
        } else if (nextRef < prevRef) {
          changedIsins[bond.isin] = 'down';
        }
      }
    }
  }

  if (updatesByIsin.size === 0) {
    return { updated: current, refreshedCount: 0, changedIsins: {} };
  }

  let latestDate = current.asOfDate;
  const nextBonds = current.bonds.map((b) => {
    const next = updatesByIsin.get(b.isin) ?? b;
    if (next.priceDate > latestDate) latestDate = next.priceDate;
    return next;
  });

  const updated: EurobondMarketApiResponse = {
    ...current,
    fetchedAt: new Date().toISOString(),
    asOfDate: latestDate,
    liveConnected: true,
    bonds: nextBonds,
  };

  return {
    updated,
    refreshedCount: updatesByIsin.size,
    changedIsins,
  };
}
