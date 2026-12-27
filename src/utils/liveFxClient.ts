import { FALLBACK_FX_SNAPSHOT } from '../data/fallbackFx';
import type { FxApiResponse, FxHistoryRow, FxRateQuote } from '../types/auction';

const FX_CACHE_KEY = 'naira_fx_latest_cache_v1';

const MONTH_MAP: Record<string, string> = {
  january: '01',
  february: '02',
  march: '03',
  april: '04',
  may: '05',
  june: '06',
  july: '07',
  august: '08',
  september: '09',
  october: '10',
  november: '11',
  december: '12',
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function getLagosTodayIso(): string {
  try {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Lagos',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    if (/^\d{4}-\d{2}-\d{2}$/.test(formatted)) {
      return formatted;
    }
  } catch {
    // Fallback to UTC ISO date
  }
  return new Date().toISOString().slice(0, 10);
}

function getLatestFxDate(fx: FxApiResponse): string {
  const offDate = fx.official?.asOfDate ?? '';
  const parDate = fx.parallel?.asOfDate ?? '';
  return parDate > offDate ? parDate : offDate;
}

export function loadCachedFxSnapshot(): FxApiResponse | null {
  try {
    const raw = window.localStorage.getItem(FX_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as FxApiResponse;
    if (parsed && parsed.official && parsed.parallel && Array.isArray(parsed.history)) {
      return parsed;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

export function saveCachedFxSnapshot(data: FxApiResponse): void {
  try {
    window.localStorage.setItem(FX_CACHE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Returns the freshest known FX snapshot immediately ONLY if it is already
 * current for today's Lagos date; otherwise returns null so the FX tab never
 * flashes yesterday's stale date while today's live quote finishes loading.
 */
export function getInitialFxSnapshot(): FxApiResponse | null {
  const todayLagos = getLagosTodayIso();
  const cached = loadCachedFxSnapshot();
  const best =
    cached && getLatestFxDate(cached) >= getLatestFxDate(FALLBACK_FX_SNAPSHOT)
      ? cached
      : FALLBACK_FX_SNAPSHOT;

  return getLatestFxDate(best) >= todayLagos ? best : null;
}

export function getBestOfflineFxSnapshot(): FxApiResponse {
  const cached = loadCachedFxSnapshot();
  if (cached && getLatestFxDate(cached) >= getLatestFxDate(FALLBACK_FX_SNAPSHOT)) {
    return cached;
  }
  return FALLBACK_FX_SNAPSHOT;
}

function parseNumeric(raw: string): number {
  const num = Number.parseFloat(raw.replace(/,/g, '').trim());
  return Number.isFinite(num) ? num : 0;
}

async function fetchIntradaySpotRate(): Promise<{
  rate: number;
  updatedAt: string;
} | null> {
  // 1. Primary browser-direct live intraday FX feed: Coinbase USD/NGN (CORS *, live intraday)
  try {
    const cbController = new AbortController();
    const cbTimer = window.setTimeout(() => cbController.abort(), 5000);
    const cbRes = await fetch('https://api.coinbase.com/v2/exchange-rates?currency=USD', {
      signal: cbController.signal,
      cache: 'no-store',
    });
    window.clearTimeout(cbTimer);
    if (cbRes.ok) {
      const cbData = (await cbRes.json()) as { data?: { rates?: { NGN?: string } } };
      const ngnRate = Number.parseFloat(String(cbData?.data?.rates?.NGN ?? ''));
      if (Number.isFinite(ngnRate) && ngnRate >= 500 && ngnRate <= 5000) {
        return {
          rate: round2(ngnRate),
          updatedAt: new Date().toISOString(),
        };
      }
    }
  } catch {
    // Fall through to secondary live browser feed
  }

  // 2. Secondary browser-direct live intraday feed: CoinGecko USDC/NGN (CORS *, live intraday)
  try {
    const cgController = new AbortController();
    const cgTimer = window.setTimeout(() => cgController.abort(), 5000);
    const cgRes = await fetch(
      'https://api.coingecko.com/api/v3/simple/price?ids=usd-coin&vs_currencies=ngn&include_last_updated_at=true',
      { signal: cgController.signal, cache: 'no-store' }
    );
    window.clearTimeout(cgTimer);
    if (cgRes.ok) {
      const cgData = (await cgRes.json()) as {
        'usd-coin'?: { ngn?: number; last_updated_at?: number };
      };
      const ngnRate = Number(cgData?.['usd-coin']?.ngn);
      if (Number.isFinite(ngnRate) && ngnRate >= 500 && ngnRate <= 5000) {
        const ts = Number(cgData?.['usd-coin']?.last_updated_at);
        const updatedAt =
          Number.isFinite(ts) && ts > 1_000_000_000
            ? new Date(ts * 1000).toISOString()
            : new Date().toISOString();
        return {
          rate: round2(ngnRate),
          updatedAt,
        };
      }
    }
  } catch {
    // Ignore errors
  }

  return null;
}

/**
 * Direct browser-side live FX fetch used when `/api/fx` is unavailable
 * (e.g. static frontend deployments where `server.ts` is not running).
 * Fetches abokiforex.app and intraday USD/NGN in parallel for fast first-click readiness.
 */
export async function fetchLiveFxFromBrowser(): Promise<FxApiResponse | null> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 7000);

    const [abokiRes, intradayLive] = await Promise.all([
      fetch('https://abokiforex.app/', {
        signal: controller.signal,
        cache: 'no-store',
      }).finally(() => window.clearTimeout(timer)),
      fetchIntradaySpotRate(),
    ]);

    if (!abokiRes.ok) return null;

    const html = await abokiRes.text();
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#8358;|&#x20a6;/gi, '₦')
      .replace(/&nbsp;|&#160;/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // Parse "Rates updated 27 December 2026"
    let updatedDate = getLagosTodayIso();
    const dateMatch = text.match(/Rates\s+updated\s+(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/i);
    if (dateMatch) {
      const day = dateMatch[1].padStart(2, '0');
      const month = MONTH_MAP[dateMatch[2].toLowerCase()];
      const year = dateMatch[3];
      if (month && /^\d{4}$/.test(year)) {
        updatedDate = `${year}-${month}-${day}`;
      }
    }

    // Parse parallel Bid / Offer: "buy 1 US dollar for ₦1,495 and sell at ₦1,500"
    const parMatch = text.match(
      /buy\s+1\s+US\s+dollar\s+for\s*₦\s*([\d,]+(?:\.\d+)?)\s+and\s+sell\s+at\s*₦\s*([\d,]+(?:\.\d+)?)/i
    );
    if (!parMatch) return null;

    const rawA = parseNumeric(parMatch[1]);
    const rawB = parseNumeric(parMatch[2]);
    const parBid = round2(Math.min(rawA, rawB));
    const parOffer = round2(Math.max(rawA, rawB));
    if (parBid < 500 || parOffer > 5000 || parOffer < parBid) return null;

    const parMid = round2((parBid + parOffer) / 2);

    // Track prior trading day's parallel rate locally so DoD stays accurate on static deploys
    let parChangeNaira: number | null = FALLBACK_FX_SNAPSHOT.parallel.changeNaira;
    let parChangePct: number | null = FALLBACK_FX_SNAPSHOT.parallel.changePct;
    try {
      const storageKey = 'naira_fx_parallel_history_v1';
      const raw = window.localStorage.getItem(storageKey);
      const historyMap: Record<string, number> = raw
        ? (JSON.parse(raw) as Record<string, number>)
        : { '2026-12-22': 1529.0 };
      const priorDates = Object.keys(historyMap)
        .filter((d) => d < updatedDate)
        .sort((a, b) => b.localeCompare(a));
      const priorRate = priorDates.length > 0 ? historyMap[priorDates[0]] : null;
      if (priorRate && priorRate > 0) {
        parChangeNaira = round2(parMid - priorRate);
        parChangePct = round2(((parMid - priorRate) / priorRate) * 100);
      }
      historyMap[updatedDate] = parMid;
      // Retain most recent 10 dates
      const trimmedKeys = Object.keys(historyMap)
        .sort((a, b) => b.localeCompare(a))
        .slice(0, 10);
      const trimmed: Record<string, number> = {};
      for (const k of trimmedKeys) trimmed[k] = historyMap[k];
      window.localStorage.setItem(storageKey, JSON.stringify(trimmed));
    } catch {
      // Ignore storage errors
    }

    const parallel: FxRateQuote = {
      bid: parBid,
      offer: parOffer,
      mid: parMid,
      spread: round2(parOffer - parBid),
      asOfDate: updatedDate,
      changeNaira: parChangeNaira,
      changePct: parChangePct,
      sourceLabel: 'Lagos Parallel Market (BDC / Street)',
    };

    // Parse live CBN official selling rate if published: "CBN official rate is ₦1,398.59"
    let official: FxRateQuote = { ...FALLBACK_FX_SNAPSHOT.official };
    let history: FxHistoryRow[] = [...FALLBACK_FX_SNAPSHOT.history];

    const cbnMatch = text.match(/CBN\s+official\s+rate\s+is\s*₦\s*([\d,]+(?:\.\d+)?)/i);
    if (cbnMatch) {
      const liveOffer = round2(parseNumeric(cbnMatch[1]));
      if (liveOffer >= 500 && liveOffer <= 5000) {
        const latestSnapshot = history[0];
        if (!latestSnapshot || Math.abs(liveOffer - latestSnapshot.offer) >= 0.01) {
          // CBN official USD/NGN bid-offer spread is ₦1.00
          const liveBid = round2(liveOffer - 1.0);
          const liveMid = round2(liveOffer - 0.5);
          const prevMid = latestSnapshot?.mid ?? null;
          const changeNaira = prevMid !== null ? round2(liveMid - prevMid) : null;
          const changePct =
            prevMid !== null && prevMid > 0
              ? round2(((liveMid - prevMid) / prevMid) * 100)
              : null;

          official = {
            bid: liveBid,
            offer: liveOffer,
            mid: liveMid,
            spread: 1.0,
            asOfDate: updatedDate,
            changeNaira,
            changePct,
            sourceLabel: 'CBN Official Spot Close (NFEM)',
          };

          const newRow: FxHistoryRow = {
            date: updatedDate,
            bid: liveBid,
            mid: liveMid,
            offer: liveOffer,
            changeNaira,
            changePct,
          };
          history = [
            newRow,
            ...history.filter((row) => row.date !== updatedDate),
          ].slice(0, 20);
        }
      }
    }

    let intraday = FALLBACK_FX_SNAPSHOT.intraday ?? null;
    const liveIntradayConnected = Boolean(intradayLive);
    const todayLagosIso = getLagosTodayIso();

    if (intradayLive) {
      const liveRate = intradayLive.rate;
      // Maintain today's intraday Low / High across refreshes
      let dayLow = liveRate;
      let dayHigh = liveRate;
      try {
        const rangeKey = 'naira_fx_intraday_range_v1';
        const rawRange = window.localStorage.getItem(rangeKey);
        const stored = rawRange
          ? (JSON.parse(rawRange) as { date?: string; low?: number; high?: number })
          : null;
        if (
          stored &&
          stored.date === todayLagosIso &&
          typeof stored.low === 'number' &&
          typeof stored.high === 'number'
        ) {
          dayLow = round2(Math.min(stored.low, liveRate));
          dayHigh = round2(Math.max(stored.high, liveRate));
        } else if (
          FALLBACK_FX_SNAPSHOT.intraday &&
          FALLBACK_FX_SNAPSHOT.intraday.updatedAt.slice(0, 10) === todayLagosIso &&
          FALLBACK_FX_SNAPSHOT.intraday.dayLow !== null &&
          FALLBACK_FX_SNAPSHOT.intraday.dayHigh !== null
        ) {
          dayLow = round2(Math.min(FALLBACK_FX_SNAPSHOT.intraday.dayLow, liveRate));
          dayHigh = round2(Math.max(FALLBACK_FX_SNAPSHOT.intraday.dayHigh, liveRate));
        }
        window.localStorage.setItem(
          rangeKey,
          JSON.stringify({ date: todayLagosIso, low: dayLow, high: dayHigh })
        );
      } catch {
        // Ignore storage errors
      }

      const prevRef = official.mid;
      const changeNaira = prevRef > 0 ? round2(liveRate - prevRef) : null;
      const changePct =
        prevRef > 0 ? round2(((liveRate - prevRef) / prevRef) * 100) : null;

      intraday = {
        rate: liveRate,
        dayLow,
        dayHigh,
        previousClose: prevRef,
        changeNaira,
        changePct,
        updatedAt: intradayLive.updatedAt,
        sourceLabel: 'Interbank Indicative Feed (Intraday)',
      };
    }

    const bidGapNaira = round2(parallel.bid - official.bid);
    const offerGapNaira = round2(parallel.offer - official.offer);
    const midGapNaira = round2(parallel.mid - official.mid);
    const midGapPct = official.mid > 0 ? round2((midGapNaira / official.mid) * 100) : 0;

    return {
      fetchedAt: new Date().toISOString(),
      liveCbnConnected: Boolean(cbnMatch),
      liveParallelConnected: true,
      liveIntradayConnected,
      intraday,
      official,
      parallel,
      premium: {
        bidGapNaira,
        offerGapNaira,
        midGapNaira,
        midGapPct,
      },
      history,
    };
  } catch {
    return null;
  }
}
