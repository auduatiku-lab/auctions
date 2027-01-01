import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { extractText } from 'unpdf';
import { fileURLToPath } from 'url';
import { AUCTION_RESULTS } from './src/data/auctions.ts';
import {
  applyDynamicBondTotalIssuance,
  FGN_BOND_TOTAL_ISSUANCE_BN,
} from './src/data/bondIssuance.ts';
import { FALLBACK_EUROBONDS_SNAPSHOT } from './src/data/fallbackEurobonds.ts';
import { FALLBACK_FX_SNAPSHOT } from './src/data/fallbackFx.ts';
import { FALLBACK_SECONDARY_SNAPSHOT } from './src/data/fallbackSnapshots.ts';
import {
  buildSpecialOmoSpec,
  SPECIAL_OMO_BILLS,
  type SpecialOmoBillSpec,
} from './src/data/specialOmoBills.ts';
import type {
  AuctionRecord,
  AuctionTranche,
  BondCalendarRow,
  BondCalendarTranche,
  BondQuarterCalendar,
  CalendarsApiResponse,
  EurobondIssuerCategory,
  EurobondMarketApiResponse,
  EurobondQuote,
  FxApiResponse,
  FxHistoryRow,
  FxIntradayQuote,
  FxRateQuote,
  InstrumentType,
  MaturitiesApiResponse,
  NtbCalendarRow,
  NtbQuarterCalendar,
  SecondaryBillQuote,
  SecondaryBondQuote,
  SecondaryMarketApiResponse,
  SecondaryMarketTurnover,
  UpcomingMarketEvent,
  UpcomingMaturityEvent,
  WeeklyMaturityBucket,
} from './src/types/auction.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const CBN_BASE = 'https://www.cbn.gov.ng/api';
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MIN_YEAR = 2024;
const NEXT_AUCTION_RETRY_MS = 2 * 60 * 1000; // 2 minutes when core data missing or error
const NEXT_AUCTION_WATCH_MS = 5 * 60 * 1000; // 5 minutes while watching for ad-hoc OMO tenders
const NEXT_AUCTION_FRESH_MS = 15 * 60 * 1000; // 15 minutes when all instruments found

interface CbnRawRow {
  id?: number;
  auctionDate?: string;
  securityType?: string;
  tenor?: string;
  maturityDate?: string;
  totalSubscription?: string | number;
  totalSuccessful?: string | number;
  rangeBid?: string;
  successfulBidRates?: string;
  rate?: string | number;
  trueYield?: string | number;
  amtOffered?: string | number;
}

interface CachedPayload {
  fetchedAt: string;
  liveCbnConnected: boolean;
  liveDmoConnected: boolean;
  auctions: AuctionRecord[];
}

let cache: { expiresAt: number; payload: CachedPayload } | null = null;
let dmoBondCache: { expiresAt: number; records: AuctionRecord[] } | null = null;
const DMO_BOND_CACHE_TTL_MS = 3 * 60 * 1000; // 3 minutes so newly uploaded DMO PDFs appear promptly

const MONTH_INDEX: Record<string, string> = {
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

function parseCbnDate(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  // Format: "December-09-2026"
  const parts = trimmed.split('-');
  if (parts.length === 3) {
    const month = MONTH_INDEX[parts[0].toLowerCase()];
    const day = parts[1].padStart(2, '0');
    const year = parts[2];
    if (month && /^\d{2}$/.test(day) && /^\d{4}$/.test(year)) {
      return `${year}-${month}-${day}`;
    }
  }
  const fallback = new Date(trimmed);
  if (!Number.isNaN(fallback.getTime())) {
    return fallback.toISOString().slice(0, 10);
  }
  return null;
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function parseNumeric(val: string | number | undefined): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  const cleaned = String(val).replace(/,/g, '').trim();
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function extractDays(tenor?: string): number | null {
  if (!tenor) return null;
  const match = String(tenor).match(/(\d+)/);
  if (!match) return null;
  const n = Number.parseInt(match[1], 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function computeTrueYield(stopRatePct: number, days: number): number {
  const r = stopRatePct / 100;
  const denom = 1 - r * (days / 365);
  if (denom <= 0) return Number(stopRatePct.toFixed(2));
  return Number(((r / denom) * 100).toFixed(2));
}

function estimateMprForDate(isoDate: string): number {
  if (isoDate >= '2026-09-22') return 23.0;
  if (isoDate >= '2026-02-24') return 26.5;
  if (isoDate >= '2025-09-23') return 27.0;
  if (isoDate >= '2024-11-26') return 27.5;
  if (isoDate >= '2024-09-24') return 27.25;
  if (isoDate >= '2024-07-23') return 26.75;
  if (isoDate >= '2024-05-21') return 26.25;
  if (isoDate >= '2024-03-26') return 24.75;
  return 22.75;
}

function formatBidRange(rangeBid?: string, successfulRange?: string): string | undefined {
  const clean = (s?: string) =>
    s
      ? s
          .replace(/\s*-\s*/g, ' – ')
          .replace(/(\d+\.\d{2})00/g, '$1%')
          .trim()
      : '';
  const allRange = clean(rangeBid);
  const sucRange = clean(successfulRange);
  if (allRange && sucRange && allRange !== sucRange) {
    return `${allRange} (Successful: ${sucRange})`;
  }
  return sucRange || allRange || undefined;
}

function normalizeCbnRows(rows: CbnRawRow[], type: 'NTB' | 'OMO'): AuctionRecord[] {
  const grouped = new Map<string, AuctionTranche[]>();

  for (const row of rows) {
    const auctionDate = parseCbnDate(row.auctionDate);
    if (!auctionDate) continue;
    const year = Number(auctionDate.slice(0, 4));
    if (year < MIN_YEAR) continue;

    const rate = parseNumeric(row.rate);
    // CBN API returns values in ₦ Millions, though occasional entries (e.g. Aug 12, 2026 NTB)
    // are mistakenly entered in ₦ Thousands (1,000x larger). Normalize any single-tranche value > ₦10T
    // or any allotment mistakenly entered 1,000x larger than subscriptions.
    const normalizeCbnMn = (rawMn: number): number =>
      rawMn > 10_000_000 ? rawMn / 1000 : rawMn;
    let offeredMn = normalizeCbnMn(parseNumeric(row.amtOffered));
    const subMn = normalizeCbnMn(parseNumeric(row.totalSubscription));
    let sucMn = normalizeCbnMn(parseNumeric(row.totalSuccessful));
    if (subMn > 0 && sucMn > subMn * 10) {
      sucMn = sucMn / 1000;
    }

    // Skip empty/malformed placeholder rows
    if (rate <= 0 && offeredMn <= 0 && subMn <= 0) continue;

    const days = extractDays(row.tenor);
    // Correct verified CBN API data-entry typo where totalSuccessful was pasted into amtOffered
    // (Dec 16, 2026 364-Day NTB: advertised offer was ₦800B, total allotted was ₦1,946.62B)
    if (
      type === 'NTB' &&
      auctionDate === '2026-12-16' &&
      days === 364 &&
      Math.abs(offeredMn - sucMn) < 1 &&
      offeredMn > 1_000_000
    ) {
      offeredMn = 800_000;
    }

    const tenor = days ? `${days}-Day` : String(row.tenor ?? 'Bill').trim();
    const maturityDate =
      parseCbnDate(row.maturityDate) ??
      (days ? addDaysIso(auctionDate, days + 1) : addDaysIso(auctionDate, 182));

    const cbnTrueYield = parseNumeric(row.trueYield);
    const secondaryRate =
      cbnTrueYield > 0
        ? Number(cbnTrueYield.toFixed(2))
        : days && rate > 0
        ? computeTrueYield(rate, days)
        : Number(rate.toFixed(2));

    const tranche: AuctionTranche = {
      tenor,
      maturityDate,
      daysToMaturity: days ?? undefined,
      offeredBn: Number((offeredMn / 1000).toFixed(2)),
      subscribedBn: Number((subMn / 1000).toFixed(2)),
      allottedBn: Number((sucMn / 1000).toFixed(2)),
      stopRate: Number(rate.toFixed(2)),
      rateChangeBps: null,
      secondaryRate,
      secondaryRateLabel: 'True Yield',
      bidRange: formatBidRange(row.rangeBid, row.successfulBidRates),
    };

    const existing = grouped.get(auctionDate) ?? [];
    // Deduplicate identical tenor on the same date (keep highest subscription row)
    const dupIdx = existing.findIndex((t) => t.tenor === tranche.tenor);
    if (dupIdx >= 0) {
      if ((tranche.subscribedBn ?? 0) > (existing[dupIdx].subscribedBn ?? 0)) {
        existing[dupIdx] = tranche;
      }
    } else {
      existing.push(tranche);
    }
    grouped.set(auctionDate, existing);
  }

  // Sort oldest -> newest to compute bps changes cleanly
  const datesAsc = [...grouped.keys()].sort((a, b) => a.localeCompare(b));
  const lastRateByTenor = new Map<string, number>();

  const records: AuctionRecord[] = [];

  for (const auctionDate of datesAsc) {
    const tranches = (grouped.get(auctionDate) ?? []).sort(
      (a, b) => (a.daysToMaturity ?? 0) - (b.daysToMaturity ?? 0)
    );

    for (const tranche of tranches) {
      if (tranche.stopRate !== null) {
        const prev = lastRateByTenor.get(tranche.tenor);
        if (prev !== undefined) {
          tranche.rateChangeBps = Math.round((tranche.stopRate - prev) * 100);
        }
        lastRateByTenor.set(tranche.tenor, tranche.stopRate);
      }
    }

    const totalOff = tranches.reduce((s, t) => s + t.offeredBn, 0);
    const totalSub = tranches.reduce((s, t) => s + (t.subscribedBn ?? 0), 0);
    const totalAllot = tranches.reduce((s, t) => s + (t.allottedBn ?? 0), 0);
    const cover = totalAllot > 0 ? (totalSub / totalAllot).toFixed(2) : '0.00';
    const topTranche = tranches[tranches.length - 1];

    const formatShortNaira = (bn: number) =>
      bn >= 1000 ? `₦${(bn / 1000).toFixed(2)}T` : `₦${bn.toFixed(2)}B`;

    const summary =
      type === 'NTB'
        ? `CBN Primary Market Auction offered ${formatShortNaira(totalOff)} across ${tranches.length} ${tranches.length === 1 ? 'tenor' : 'tenors'}, attracting ${formatShortNaira(totalSub)} in bids with ${formatShortNaira(totalAllot)} allotted (${cover}x cover); ${topTranche.tenor} cleared at ${topTranche.stopRate?.toFixed(2)}%.`
        : `CBN Open Market Operations auction offered ${formatShortNaira(totalOff)} across ${tranches.length} ${tranches.length === 1 ? 'bill' : 'bills'}, drawing ${formatShortNaira(totalSub)} in bids and allotting ${formatShortNaira(totalAllot)} (${cover}x cover); ${topTranche.tenor} stopped at ${topTranche.stopRate?.toFixed(2)}%.`;

    records.push({
      id: `${type.toLowerCase()}-${auctionDate}`,
      type,
      status: 'published',
      auctionDate,
      settlementDate: addDaysIso(auctionDate, 1),
      issuer: type === 'NTB' ? 'CBN / DMO' : 'CBN',
      summary,
      mprAtAuction: estimateMprForDate(auctionDate),
      sourceLabel: 'CBN Official Government Securities API',
      tranches,
    });
  }

  return records;
}

async function fetchCbnEndpoint(endpoint: string): Promise<CbnRawRow[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(`${CBN_BASE}/${endpoint}`, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; NairaAuctions/1.0)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`CBN HTTP ${res.status} on ${endpoint}`);
    }
    const json = await res.json();
    return Array.isArray(json) ? (json as CbnRawRow[]) : [];
  } finally {
    clearTimeout(timer);
  }
}

function extractRowSlice(text: string, labelPattern: RegExp, allLabels: RegExp[]): string {
  const startMatch = labelPattern.exec(text);
  if (!startMatch) return '';
  const valueStart = startMatch.index + startMatch[0].length;
  let valueEnd = text.length;
  for (const nextPattern of allLabels) {
    nextPattern.lastIndex = 0;
    const sub = text.slice(valueStart);
    const m = nextPattern.exec(sub);
    if (m && m.index >= 0) {
      const candidateEnd = valueStart + m.index;
      if (candidateEnd < valueEnd) {
        valueEnd = candidateEnd;
      }
    }
  }
  return text.slice(valueStart, valueEnd).trim();
}

function parseDmoNairaTokensBn(slice: string): number[] {
  const tokens: number[] = [];
  const regex = /(?:₦\s*([\d,]+(?:\.\d+)?)\s*(trillion|billion|million)?|(?<![0-9A-Za-z])-(?![0-9A-Za-z]))/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(slice)) !== null) {
    if (!m[1]) {
      tokens.push(0);
      continue;
    }
    const raw = Number.parseFloat(m[1].replace(/,/g, ''));
    if (!Number.isFinite(raw)) continue;
    const unit = (m[2] ?? 'billion').toLowerCase();
    let bn = raw;
    if (unit === 'trillion') bn = raw * 1000;
    else if (unit === 'million') bn = raw / 1000;
    else if (raw >= 1_000_000) bn = raw / 1_000_000_000;
    tokens.push(Number(bn.toFixed(2)));
  }
  return tokens;
}

function parseDmoBondResultPdf(text: string, title: string): AuctionRecord | null {
  const normalized = text.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  const rowLabels = [
    /DESCRIPTION\b/i,
    /Auction Date\s*:/i,
    /Settlement Date\s*:/i,
    /Maturity Date\s*:/i,
    /Tenors?\s*:/i,
    /Term-To-Maturity\s*:/i,
    /Amount Offered\s*:/i,
    /Total Bids\s*:/i,
    /Successful Bids\s*:/i,
    /Subscription\s*:/i,
    /Amount Allotted(?:\s+to\s+Market)?\s*:/i,
    /Non-Competitive\s+(?:Allotment|Bid)\s*:/i,
    /Range of Bids\s*:/i,
    /Marginal Rates?\s*:/i,
    /DEBT MANAGEMENT OFFICE|Website\s*:|Tel\s*:|Auction Result\s+for/i,
  ];

  const descSlice = extractRowSlice(normalized, /DESCRIPTION\b/i, rowLabels);
  const securities = [...descSlice.matchAll(/(\d+(?:\.\d+)?%\s*FGN\s+[A-Z]{3}\s+\d{4})/gi)].map(
    (m) => m[1].replace(/\s+/g, ' ').trim().toUpperCase()
  );
  if (securities.length === 0) return null;

  const auctionDateSlice = extractRowSlice(normalized, /Auction Date\s*:/i, rowLabels);
  const settlementDateSlice = extractRowSlice(normalized, /Settlement Date\s*:/i, rowLabels);
  const maturityDateSlice = extractRowSlice(normalized, /Maturity Date\s*:/i, rowLabels);
  const tenorsSlice = extractRowSlice(normalized, /Tenors?\s*:/i, rowLabels);
  const offeredSlice = extractRowSlice(normalized, /Amount Offered\s*:/i, rowLabels);
  const subSlice = extractRowSlice(normalized, /Subscription\s*:/i, rowLabels);
  const allottedSlice = extractRowSlice(
    normalized,
    /Amount Allotted(?:\s+to\s+Market)?\s*:/i,
    rowLabels
  );
  const nonCompSlice = extractRowSlice(
    normalized,
    /Non-Competitive\s+(?:Allotment|Bid)\s*:/i,
    rowLabels
  );
  const bidRangeSlice = extractRowSlice(normalized, /Range of Bids\s*:/i, rowLabels);
  const marginalSlice = extractRowSlice(normalized, /Marginal Rates?\s*:/i, rowLabels);

  const dateMatches = [...auctionDateSlice.matchAll(/([A-Za-z]+\s+\d{1,2},?\s+\d{4})/g)];
  const auctionDate = dateMatches[0] ? parseMonthDayYearToIso(dateMatches[0][1]) : null;
  if (!auctionDate || Number(auctionDate.slice(0, 4)) < MIN_YEAR) return null;

  const settleMatches = [...settlementDateSlice.matchAll(/([A-Za-z]+\s+\d{1,2},?\s+\d{4})/g)];
  const settlementDate =
    (settleMatches[0] ? parseMonthDayYearToIso(settleMatches[0][1]) : null) ??
    addDaysIso(auctionDate, 2);

  const maturityDates = [...maturityDateSlice.matchAll(/([A-Za-z]+\s+\d{1,2},?\s+\d{4})/g)].map(
    (m) => parseMonthDayYearToIso(m[1]) ?? ''
  );
  const tenors = [...tenorsSlice.matchAll(/(\d+)\s*[-\s]?Years?/gi)].map((m) => `${m[1]}-Year`);
  const offered = parseDmoNairaTokensBn(offeredSlice);
  const subscribed = parseDmoNairaTokensBn(subSlice);
  const allotted = parseDmoNairaTokensBn(allottedSlice);
  const nonComp = parseDmoNairaTokensBn(nonCompSlice);
  const bidRanges = [
    ...bidRangeSlice.matchAll(/(\d+(?:\.\d+)?)%\s*[-–—]\s*(\d+(?:\.\d+)?)%/g),
  ].map((m) => `${Number(m[1]).toFixed(2)}% – ${Number(m[2]).toFixed(2)}%`);
  const marginalRates = [...marginalSlice.matchAll(/(\d+(?:\.\d+)?)%/g)].map((m) =>
    Number(Number.parseFloat(m[1]).toFixed(2))
  );

  if (marginalRates.length === 0 && allotted.length === 0) return null;

  const tranches: AuctionTranche[] = securities.map((securityName, idx) => {
    const couponMatch = securityName.match(/^(\d+(?:\.\d+)?)%/);
    const coupon = couponMatch ? Number(Number.parseFloat(couponMatch[1]).toFixed(2)) : null;
    const escapedSec = securityName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const isNewIssue = new RegExp(`${escapedSec}\\s*\\(\\s*New\\s+Issue`, 'i').test(normalized);
    const ncVal = nonComp[idx] ?? 0;

    return {
      tenor: tenors[idx] ?? 'Bond',
      securityName,
      issueType: isNewIssue ? 'New Issue' : 'Re-opening',
      maturityDate: maturityDates[idx] || addDaysIso(auctionDate, 365 * 5),
      offeredBn: offered[idx] ?? 0,
      subscribedBn: subscribed[idx] ?? null,
      allottedBn: allotted[idx] ?? null,
      ...(ncVal > 0 ? { nonCompetitiveBn: ncVal } : {}),
      stopRate: marginalRates[idx] ?? null,
      rateChangeBps: null,
      secondaryRate: coupon,
      secondaryRateLabel: 'Coupon',
      bidRange: bidRanges[idx],
    };
  });

  const totalOff = tranches.reduce((s, t) => s + t.offeredBn, 0);
  const totalSub = tranches.reduce((s, t) => s + (t.subscribedBn ?? 0), 0);
  const totalAllot = tranches.reduce(
    (s, t) => s + (t.allottedBn ?? 0) + (t.nonCompetitiveBn ?? 0),
    0
  );
  const rates = tranches.map((t) => t.stopRate).filter((r): r is number => r !== null);
  const minRate = rates.length > 0 ? Math.min(...rates).toFixed(2) : null;
  const maxRate = rates.length > 0 ? Math.max(...rates).toFixed(2) : null;
  const rateText =
    minRate && maxRate
      ? minRate === maxRate
        ? `${minRate}%`
        : `${minRate}%–${maxRate}%`
      : 'published levels';

  const summary = `DMO FGN Bond auction offered ${formatShortNairaFromBn(totalOff)} across ${tranches.length} ${tranches.length === 1 ? 'security' : 'securities'}, drawing ${formatShortNairaFromBn(totalSub)} in subscriptions with ${formatShortNairaFromBn(totalAllot)} total allotment at marginal rates of ${rateText}.`;

  return {
    id: `bond-${auctionDate}`,
    type: 'BOND',
    status: 'published',
    auctionDate,
    settlementDate,
    issuer: 'DMO',
    summary,
    mprAtAuction: estimateMprForDate(auctionDate),
    sourceLabel: `DMO Official PDF (${title})`,
    tranches,
  };
}

const parsedDmoPdfByUrl = new Map<string, AuctionRecord>();
let dmoBondsInFlight: Promise<AuctionRecord[]> | null = null;

async function fetchLiveDmoBondAuctions(forceRefresh = false): Promise<AuctionRecord[]> {
  if (!forceRefresh && dmoBondCache && Date.now() < dmoBondCache.expiresAt) {
    return dmoBondCache.records;
  }
  if (!forceRefresh && dmoBondsInFlight) {
    return dmoBondsInFlight;
  }

  const run = (async (): Promise<AuctionRecord[]> => {
    try {
      const xml = await fetchDmoRssXml(
        'https://www.dmo.gov.ng/fgn-bonds/auction?format=rss',
        forceRefresh
      );
      if (!xml) {
        return dmoBondCache?.records ?? [];
      }
      const seenTitles = new Set<string>();
      const rawItems = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)]
        .map((m) => {
          const block = m[1];
          const title = block.match(/<title>([^<]+)<\/title>/i)?.[1]?.trim() ?? '';
          const link = block
            .match(/<link>([^<]+)<\/link>/i)?.[1]
            ?.trim()
            .replace(/\?format=html$/i, '');
          if (!link) return null;
          return {
            title,
            pdfUrl: link.endsWith('/file') ? link : `${link}/file`,
          };
        })
        .filter((item): item is { title: string; pdfUrl: string } => {
          if (!item) return false;
          const normTitle = item.title.toLowerCase().replace(/[^a-z0-9]/g, '');
          if (seenTitles.has(normTitle)) return false;
          seenTitles.add(normTitle);
          return true;
        })
        // Historical bond results through Nov 2026 are already bundled; only fetch the 3 newest PDFs live
        .slice(0, 3);

      const parsed = await Promise.all(
        rawItems.map(async (item) => {
          const cachedRec = parsedDmoPdfByUrl.get(item.pdfUrl);
          if (cachedRec) return cachedRec;
          const text = await fetchPdfText(item.pdfUrl);
          if (!text) return null;
          const rec = parseDmoBondResultPdf(text, item.title);
          if (rec) {
            parsedDmoPdfByUrl.set(item.pdfUrl, rec);
          }
          return rec;
        })
      );

      const byMonth = new Map<string, AuctionRecord>();
      for (const rec of parsed) {
        if (!rec) continue;
        const monthKey = rec.auctionDate.slice(0, 7);
        if (!byMonth.has(monthKey)) {
          byMonth.set(monthKey, rec);
        }
      }

      const records = [...byMonth.values()];
      dmoBondCache = { expiresAt: Date.now() + DMO_BOND_CACHE_TTL_MS, records };
      return records;
    } catch (err) {
      if (!isTransientNetworkError(err)) {
        console.warn('Live DMO bond results fetch failed:', err);
      }
      return dmoBondCache?.records ?? [];
    }
  })();

  if (!forceRefresh) {
    dmoBondsInFlight = run;
  }
  try {
    return await run;
  } finally {
    if (dmoBondsInFlight === run) {
      dmoBondsInFlight = null;
    }
  }
}

async function fetchPendingBondOfferCardIfDue(
  existingBondMonths: Set<string>
): Promise<AuctionRecord | null> {
  try {
    const todayIso = new Date().toISOString().slice(0, 10);
    const xml = await fetchDmoRssXml(
      'https://www.dmo.gov.ng/fgn-bonds/bonds-offer-circular?format=rss'
    );
    if (!xml) return null;
    const latest = extractFirstRssPdfLink(xml);
    if (!latest) return null;
    const text = await fetchPdfText(latest.pdfUrl);
    if (!text) return null;

    const dateMatch = text.match(/Auction\s+Date\s*:\s*([A-Za-z]+\s+\d{1,2},?\s+\d{4})/i);
    const settleMatch = text.match(/Settlement\s+Date\s*:\s*([A-Za-z]+\s+\d{1,2},?\s+\d{4})/i);
    const auctionDate = dateMatch ? parseMonthDayYearToIso(dateMatch[1]) : null;
    if (!auctionDate || auctionDate > todayIso || existingBondMonths.has(auctionDate.slice(0, 7))) {
      return null;
    }

    const settlementDate =
      (settleMatch ? parseMonthDayYearToIso(settleMatch[1]) : null) ??
      addDaysIso(auctionDate, 2);

    const trancheRegex =
      /₦\s*([\d,]+(?:\.\d+)?)\s*[–—-]\s*([0-9.]+%\s*FGN\s+[A-Z]{3}\s+\d{4})(?:\s*\(([^)]+)\))?/gi;
    const tranches: AuctionTranche[] = [];
    let match: RegExpExecArray | null;
    while ((match = trancheRegex.exec(text)) !== null) {
      const rawAmount = Number.parseFloat(match[1].replace(/,/g, ''));
      if (!Number.isFinite(rawAmount) || rawAmount <= 0) continue;
      const offeredBn = Number(
        (rawAmount >= 1_000_000 ? rawAmount / 1_000_000_000 : rawAmount).toFixed(2)
      );
      const securityName = match[2].replace(/\s+/g, ' ').trim().toUpperCase();
      const note = match[3] ?? '';
      const tenorMatch = note.match(/(\d+)\s*[-\s]?Year/i);
      const couponMatch = securityName.match(/^(\d+(?:\.\d+)?)%/);
      const maturityYearMatch = securityName.match(/FGN\s+([A-Z]{3})\s+(\d{4})/);
      const monthMap: Record<string, string> = {
        JAN: '01',
        FEB: '02',
        MAR: '03',
        APR: '04',
        MAY: '05',
        JUN: '06',
        JUL: '07',
        AUG: '08',
        SEP: '09',
        OCT: '10',
        NOV: '11',
        DEC: '12',
      };
      const approxMaturity = maturityYearMatch
        ? `${maturityYearMatch[2]}-${monthMap[maturityYearMatch[1]] ?? '01'}-20`
        : addDaysIso(auctionDate, 365 * 5);

      tranches.push({
        tenor: tenorMatch ? `${tenorMatch[1]}-Year` : 'Bond',
        securityName,
        issueType: /new\s+issue/i.test(note) ? 'New Issue' : 'Re-opening',
        maturityDate: approxMaturity,
        offeredBn,
        subscribedBn: null,
        allottedBn: null,
        stopRate: null,
        rateChangeBps: null,
        secondaryRate: couponMatch ? Number(Number.parseFloat(couponMatch[1]).toFixed(2)) : null,
        secondaryRateLabel: 'Coupon',
      });
    }

    if (tranches.length === 0) return null;
    const totalOff = tranches.reduce((s, t) => s + t.offeredBn, 0);

    return {
      id: `bond-${auctionDate}`,
      type: 'BOND',
      status: 'pending',
      auctionDate,
      settlementDate,
      issuer: 'DMO',
      summary: `DMO FGN Bond auction held ${auctionDate} (${formatShortNairaFromBn(totalOff)} offered across ${tranches.length} securities). Monitoring dmo.gov.ng automatically for official result PDF upload — or click Record Results to enter dealer-desk figures now.`,
      mprAtAuction: estimateMprForDate(auctionDate),
      sourceLabel: `DMO Official Offer Circular (${latest.title})`,
      tranches,
    };
  } catch {
    return null;
  }
}

function mergeAndComputeBondDeltas(
  staticBonds: AuctionRecord[],
  liveDmoBonds: AuctionRecord[],
  pendingBond: AuctionRecord | null
): AuctionRecord[] {
  const byMonth = new Map<string, AuctionRecord>();
  for (const b of staticBonds) {
    byMonth.set(b.auctionDate.slice(0, 7), b);
  }
  for (const b of liveDmoBonds) {
    byMonth.set(b.auctionDate.slice(0, 7), b);
  }
  if (pendingBond && !byMonth.has(pendingBond.auctionDate.slice(0, 7))) {
    byMonth.set(pendingBond.auctionDate.slice(0, 7), pendingBond);
  }

  // Sort oldest -> newest to compute accurate bps changes per bond security
  const asc = [...byMonth.values()].sort((a, b) => a.auctionDate.localeCompare(b.auctionDate));
  const lastRateBySecurity = new Map<string, number>();

  for (const rec of asc) {
    if (rec.status === 'pending') continue;
    for (const tranche of rec.tranches) {
      const key = (tranche.securityName ?? tranche.tenor).toUpperCase();
      if (tranche.stopRate !== null) {
        const prev = lastRateBySecurity.get(key);
        if (prev !== undefined) {
          tranche.rateChangeBps = Math.round((tranche.stopRate - prev) * 100);
        }
        lastRateBySecurity.set(key, tranche.stopRate);
      }
    }
  }

  return applyDynamicBondTotalIssuance(asc);
}

let liveAuctionsInFlight: Promise<CachedPayload> | null = null;

async function getLiveAuctions(forceRefresh = false): Promise<CachedPayload> {
  if (!forceRefresh && cache && Date.now() < cache.expiresAt) {
    return cache.payload;
  }
  if (!forceRefresh && liveAuctionsInFlight) {
    return liveAuctionsInFlight;
  }

  const run = (async (): Promise<CachedPayload> => {
    const staticBonds = AUCTION_RESULTS.filter((a) => a.type === 'BOND');

    const [ntbResult, omoResult, liveDmoBonds] = await Promise.all([
      fetchCbnEndpoint('GetAllSecuritiesNTB').catch((err) => {
        if (!isTransientNetworkError(err)) {
          console.warn('CBN NTB fetch failed:', err);
        }
        return null;
      }),
      fetchCbnEndpoint('GetAllSecuritiesOMO').catch((err) => {
        if (!isTransientNetworkError(err)) {
          console.warn('CBN OMO fetch failed:', err);
        }
        return null;
      }),
      fetchLiveDmoBondAuctions(forceRefresh),
    ]);

    const liveNtb = ntbResult ? normalizeCbnRows(ntbResult, 'NTB') : [];
    const liveOmo = omoResult ? normalizeCbnRows(omoResult, 'OMO') : [];
    const liveCbnConnected = liveNtb.length > 0 || liveOmo.length > 0;
    const liveDmoConnected = liveDmoBonds.length > 0;

    const publishedBondMonths = new Set<string>([
      ...staticBonds.map((b) => b.auctionDate.slice(0, 7)),
      ...liveDmoBonds.map((b) => b.auctionDate.slice(0, 7)),
    ]);
    const pendingBond = await fetchPendingBondOfferCardIfDue(publishedBondMonths);
    const mergedBonds = mergeAndComputeBondDeltas(staticBonds, liveDmoBonds, pendingBond);

    // Preserve curated editorial summaries where available for flagship NTB/OMO dates
    const curatedById = new Map<string, AuctionRecord>(AUCTION_RESULTS.map((a) => [a.id, a]));
    const mergeCuratedSummary = (record: AuctionRecord): AuctionRecord => {
      const curated = curatedById.get(record.id);
      if (curated && curated.status !== 'pending') {
        return { ...record, summary: curated.summary };
      }
      return record;
    };

    const finalNtb = liveCbnConnected
      ? liveNtb.map(mergeCuratedSummary)
      : AUCTION_RESULTS.filter((a) => a.type === 'NTB');
    const finalOmo = liveCbnConnected
      ? liveOmo.map(mergeCuratedSummary)
      : AUCTION_RESULTS.filter((a) => a.type === 'OMO');

    const combined: AuctionRecord[] = [...finalNtb, ...finalOmo, ...mergedBonds].sort((a, b) =>
      b.auctionDate.localeCompare(a.auctionDate)
    );

    const payload: CachedPayload = {
      fetchedAt: new Date().toISOString(),
      liveCbnConnected,
      liveDmoConnected,
      auctions: combined,
    };

    cache = { expiresAt: Date.now() + CACHE_TTL_MS, payload };
    return payload;
  })();

  if (!forceRefresh) {
    liveAuctionsInFlight = run;
  }
  try {
    return await run;
  } finally {
    if (liveAuctionsInFlight === run) {
      liveAuctionsInFlight = null;
    }
  }
}

interface NextAuctionEntry {
  instrument: InstrumentType | null;
  available: boolean;
  auctionDate: string | null;
  totalOffer: string | null;
  offerSummary: string | null;
}

interface NextAuctionState {
  status: 'searching' | 'ready' | 'error';
  checkedAt: string | null;
  error: string | null;
  byType: Record<'ALL' | InstrumentType, NextAuctionEntry>;
  sources: Array<{ title: string; uri: string }>;
}

function createEmptyNextAuctionByType(): Record<'ALL' | InstrumentType, NextAuctionEntry> {
  return {
    ALL: { instrument: null, available: false, auctionDate: null, totalOffer: null, offerSummary: null },
    NTB: { instrument: 'NTB', available: false, auctionDate: null, totalOffer: null, offerSummary: null },
    OMO: { instrument: 'OMO', available: false, auctionDate: null, totalOffer: null, offerSummary: null },
    BOND: { instrument: 'BOND', available: false, auctionDate: null, totalOffer: null, offerSummary: null },
  };
}

let geminiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
  }
  return geminiClient;
}

let nextAuctionState: NextAuctionState = {
  status: 'searching',
  checkedAt: null,
  error: null,
  byType: createEmptyNextAuctionByType(),
  sources: [],
};
let nextAuctionExpiresAt = 0;
let geminiRateLimitedUntil = 0;
let inFlightNextAuction: Promise<NextAuctionState> | null = null;
let nextAuctionTimer: ReturnType<typeof setTimeout> | null = null;

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

function cleanStringField(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.replace(/\s+/g, ' ').trim();
  if (!trimmed || /^(null|none|n\/a|unknown|tbd)$/i.test(trimmed)) return null;
  return trimmed;
}

function formatShortNairaFromBn(bn: number): string {
  if (bn >= 1000) {
    return `₦${(bn / 1000).toFixed(2)}T`;
  }
  const rounded = Math.round(bn * 100) / 100;
  return `₦${Number.isInteger(rounded) ? rounded : rounded.toFixed(2)}B`;
}

function parseMonthDayYearToIso(raw: string): string | null {
  const m = raw.trim().match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  if (!m) return null;
  const month = MONTH_INDEX[m[1].toLowerCase()];
  if (!month) return null;
  const day = m[2].padStart(2, '0');
  return `${m[3]}-${month}-${day}`;
}

function parseDdMmYyToIso(raw: string): string | null {
  const m = raw.trim().match(/^(\d{2})\/(\d{2})\/(\d{2,4})$/);
  if (!m) return null;
  const year = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${year}-${m[2]}-${m[1]}`;
}

function parseJsonObjectFromText(raw: string): Record<string, unknown> | null {
  const stripped = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();
  const start = stripped.indexOf('{');
  const end = stripped.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(stripped.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function isTransientNetworkError(err: unknown): boolean {
  if (!err) return false;
  const name = err instanceof Error ? err.name : String((err as { name?: unknown }).name ?? '');
  const message =
    err instanceof Error ? err.message : String((err as { message?: unknown }).message ?? err);
  return (
    name === 'AbortError' ||
    name === 'TimeoutError' ||
    /abort|timeout|timed out|fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|UND_ERR/i.test(
      message
    )
  );
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = 12000,
  init?: RequestInit
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: '*/*',
        ...(init?.headers ?? {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

const dmoRssCache = new Map<string, { xml: string | null; expiresAt: number }>();
const dmoRssInFlight = new Map<string, Promise<string | null>>();

/**
 * Shared, deduplicated DMO RSS fetcher with success caching and failure backoff
 * so concurrent endpoints never overload dmo.gov.ng or surface upstream AbortErrors.
 */
async function fetchDmoRssXml(url: string, forceRefresh = false): Promise<string | null> {
  const cached = dmoRssCache.get(url);
  if (!forceRefresh && cached && Date.now() < cached.expiresAt) {
    return cached.xml;
  }

  const existing = dmoRssInFlight.get(url);
  if (existing) {
    return existing;
  }

  const task = (async (): Promise<string | null> => {
    try {
      const res = await fetchWithTimeout(url, 12000);
      if (!res.ok) {
        dmoRssCache.set(url, {
          xml: cached?.xml ?? null,
          expiresAt: Date.now() + 3 * 60 * 1000,
        });
        return cached?.xml ?? null;
      }
      const xml = await res.text();
      dmoRssCache.set(url, { xml, expiresAt: Date.now() + 10 * 60 * 1000 });
      return xml;
    } catch {
      dmoRssCache.set(url, {
        xml: cached?.xml ?? null,
        expiresAt: Date.now() + 3 * 60 * 1000,
      });
      return cached?.xml ?? null;
    } finally {
      dmoRssInFlight.delete(url);
    }
  })();

  dmoRssInFlight.set(url, task);
  return task;
}

async function fetchPdfText(url: string): Promise<string | null> {
  try {
    const res = await fetchWithTimeout(url, 14000);
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    const { text } = await extractText(buf, { mergePages: true });
    return text || null;
  } catch {
    return null;
  }
}

function extractFirstRssPdfLink(xml: string): { title: string; pdfUrl: string } | null {
  const itemMatch = xml.match(/<item>([\s\S]*?)<\/item>/i);
  if (!itemMatch) return null;
  const itemXml = itemMatch[1];
  const titleMatch = itemXml.match(/<title>([^<]+)<\/title>/i);
  const linkMatch = itemXml.match(/<link>([^<]+)<\/link>/i);
  if (!linkMatch) return null;
  const rawLink = linkMatch[1].trim().replace(/\?format=html$/i, '');
  const pdfUrl = rawLink.endsWith('/file') ? rawLink : `${rawLink}/file`;
  return {
    title: titleMatch ? titleMatch[1].trim() : 'DMO Official Document',
    pdfUrl,
  };
}

async function fetchNextBondFromDmo(
  minDateIso: string
): Promise<{ entry: NextAuctionEntry; source?: { title: string; uri: string } }> {
  const empty: NextAuctionEntry = {
    instrument: 'BOND',
    available: false,
    auctionDate: null,
    totalOffer: null,
    offerSummary: null,
  };

  // 1. Check latest official DMO FGN Bond Offer Circular (most detailed & authoritative)
  try {
    const xml = await fetchDmoRssXml(
      'https://www.dmo.gov.ng/fgn-bonds/bonds-offer-circular?format=rss'
    );
    if (xml) {
      const latest = extractFirstRssPdfLink(xml);
      if (latest) {
        const text = await fetchPdfText(latest.pdfUrl);
        if (text) {
          const dateMatch = text.match(/Auction\s+Date\s*:\s*([A-Za-z]+\s+\d{1,2},?\s+\d{4})/i);
          const isoDate = dateMatch ? parseMonthDayYearToIso(dateMatch[1]) : null;
          if (isoDate && isoDate >= minDateIso) {
            const trancheRegex =
              /₦\s*([\d,]+(?:\.\d+)?)\s*[–—-]\s*([0-9.]+%\s*FGN\s+[A-Z]{3}\s+\d{4})(?:\s*\(([^)]+)\))?/gi;
            const tranches: Array<{ bn: number; label: string; note?: string }> = [];
            let match: RegExpExecArray | null;
            while ((match = trancheRegex.exec(text)) !== null) {
              const rawAmount = Number.parseFloat(match[1].replace(/,/g, ''));
              if (!Number.isFinite(rawAmount) || rawAmount <= 0) continue;
              const bn = rawAmount >= 1_000_000 ? rawAmount / 1_000_000_000 : rawAmount;
              tranches.push({
                bn,
                label: match[2].replace(/\s+/g, ' ').trim(),
                note: match[3]?.replace(/\s+/g, ' ').trim(),
              });
            }

            const totalBn = tranches.reduce((sum, t) => sum + t.bn, 0);
            const totalOffer = totalBn > 0 ? formatShortNairaFromBn(totalBn) : null;
            let offerSummary: string | null = null;
            if (tranches.length > 0) {
              const allReopenings = tranches.every((t) => /re-?opening/i.test(t.note ?? ''));
              const noun = allReopenings
                ? tranches.length === 1
                  ? 're-opening'
                  : 're-openings'
                : tranches.length === 1
                ? 'bond'
                : 'bonds';
              const parts = tranches.map(
                (t) => `${t.label} (${formatShortNairaFromBn(t.bn)})`
              );
              const joined =
                parts.length > 1
                  ? `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`
                  : parts[0];
              offerSummary = `${tranches.length} ${noun}: ${joined}`;
            }

            return {
              entry: {
                instrument: 'BOND',
                available: true,
                auctionDate: isoDate,
                totalOffer,
                offerSummary,
              },
              source: { title: latest.title, uri: latest.pdfUrl },
            };
          }
        }
      }
    }
  } catch (err) {
    if (!isTransientNetworkError(err)) {
      console.warn('DMO bond offer circular check failed:', err);
    }
  }

  // 2. Fallback to latest official DMO FGN Bond Issuance Calendar
  try {
    const xml = await fetchDmoRssXml(
      'https://www.dmo.gov.ng/fgn-bonds/bonds-issuance-calendar?format=rss'
    );
    if (xml) {
      const latest = extractFirstRssPdfLink(xml);
      if (latest) {
        const text = await fetchPdfText(latest.pdfUrl);
        if (text) {
          const bondHeaders: string[] = [];
          const headerRegex = /([0-9.]+%\s*FGN\s*[A-Z]{3}\s*\d{4})/gi;
          let hm: RegExpExecArray | null;
          while ((hm = headerRegex.exec(text)) !== null) {
            const clean = hm[1].replace(/FGN\s*([A-Z]{3})\s*(\d{4})/i, 'FGN $1 $2').replace(/\s+/g, ' ');
            if (!bondHeaders.includes(clean)) bondHeaders.push(clean);
          }

          const rowRegex =
            /((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4})\s+([\d.,\s-]+)/gi;
          const upcoming: Array<{ iso: string; nums: number[] }> = [];
          let rm: RegExpExecArray | null;
          while ((rm = rowRegex.exec(text)) !== null) {
            const iso = parseMonthDayYearToIso(rm[1]);
            if (!iso || iso < minDateIso) continue;
            const nums = (rm[2].match(/\d[\d,]*\.\d{2}/g) ?? [])
              .map((n) => Number.parseFloat(n.replace(/,/g, '')))
              .filter((n) => Number.isFinite(n) && n > 0);
            upcoming.push({ iso, nums });
          }

          upcoming.sort((a, b) => a.iso.localeCompare(b.iso));
          if (upcoming.length > 0) {
            const next = upcoming[0];
            const totalBn = next.nums.length > 0 ? next.nums[next.nums.length - 1] : 0;
            const trancheAmounts = next.nums.slice(0, Math.max(0, next.nums.length - 1));
            let offerSummary: string | null = null;
            if (bondHeaders.length > 0 && bondHeaders.length === trancheAmounts.length) {
              const parts = bondHeaders.map(
                (label, idx) => `${label} (${formatShortNairaFromBn(trancheAmounts[idx])})`
              );
              offerSummary = `${parts.length} bonds: ${parts.join(', ')}`;
            } else if (bondHeaders.length > 0) {
              offerSummary = `${bondHeaders.join(', ')}`;
            }
            return {
              entry: {
                instrument: 'BOND',
                available: true,
                auctionDate: next.iso,
                totalOffer: totalBn > 0 ? formatShortNairaFromBn(totalBn) : null,
                offerSummary,
              },
              source: { title: latest.title, uri: latest.pdfUrl },
            };
          }
        }
      }
    }
  } catch (err) {
    if (!isTransientNetworkError(err)) {
      console.warn('DMO bond issuance calendar check failed:', err);
    }
  }

  return { entry: empty };
}

interface CbnDocItem {
  title?: string;
  link?: string;
  documentDate?: string;
}

async function fetchNextNtbFromCbn(
  minDateIso: string
): Promise<{ entry: NextAuctionEntry; source?: { title: string; uri: string } }> {
  const empty: NextAuctionEntry = {
    instrument: 'NTB',
    available: false,
    auctionDate: null,
    totalOffer: null,
    offerSummary: null,
  };

  try {
    const res = await fetchWithTimeout('https://www.cbn.gov.ng/api/GetAllDocuments', 10000);
    if (!res.ok) return { entry: empty };
    const docs = (await res.json()) as CbnDocItem[];
    if (!Array.isArray(docs)) return { entry: empty };

    const candidates = docs
      .filter((d) => {
        const hay = `${d.title ?? ''} ${d.link ?? ''}`;
        return (
          /treasury\s*bills|\bntb\b/i.test(hay) &&
          /issue|calen|calander|prog/i.test(hay) &&
          /\.pdf$/i.test(d.link ?? '')
        );
      })
      .slice(0, 3);

    for (const doc of candidates) {
      if (!doc.link) continue;
      const pdfUrl = doc.link.startsWith('http')
        ? doc.link
        : `https://www.cbn.gov.ng${encodeURI(doc.link.startsWith('/') ? doc.link : `/${doc.link}`)}`;
      const text = await fetchPdfText(pdfUrl);
      if (!text) continue;

      // CBN NTB Issue Programme rows:
      // DD/MM/YY DD/MM/YY <mat91> <mat182> <mat364> <matTot> <iss91> <iss182> <iss364> <issTot> (in ₦'000)
      const rowRegex =
        /(\d{2}\/\d{2}\/\d{2,4})\s+(\d{2}\/\d{2}\/\d{2,4})\s+([\d,-]+)\s+([\d,-]+)\s+([\d,-]+)\s+([\d,-]+)\s+([\d,-]+)\s+([\d,-]+)\s+([\d,-]+)\s+([\d,-]+)/g;
      const upcoming: Array<{
        iso: string;
        iss91Bn: number;
        iss182Bn: number;
        iss364Bn: number;
        issTotalBn: number;
      }> = [];

      const parseThousandsToBn = (token: string): number => {
        const cleaned = token.replace(/,/g, '').trim();
        if (!cleaned || cleaned === '-') return 0;
        const val = Number.parseFloat(cleaned);
        return Number.isFinite(val) && val > 0 ? val / 1_000_000 : 0;
      };

      let match: RegExpExecArray | null;
      while ((match = rowRegex.exec(text)) !== null) {
        const auctionIso = parseDdMmYyToIso(match[1]);
        if (!auctionIso || auctionIso < minDateIso) continue;
        const iss91Bn = parseThousandsToBn(match[7]);
        const iss182Bn = parseThousandsToBn(match[8]);
        const iss364Bn = parseThousandsToBn(match[9]);
        const issTotalBn = parseThousandsToBn(match[10]) || iss91Bn + iss182Bn + iss364Bn;
        if (issTotalBn <= 0) continue;
        upcoming.push({ iso: auctionIso, iss91Bn, iss182Bn, iss364Bn, issTotalBn });
      }

      upcoming.sort((a, b) => a.iso.localeCompare(b.iso));
      if (upcoming.length > 0) {
        const next = upcoming[0];
        const parts: string[] = [];
        if (next.iss91Bn > 0) parts.push(`91-day (${formatShortNairaFromBn(next.iss91Bn)})`);
        if (next.iss182Bn > 0) parts.push(`182-day (${formatShortNairaFromBn(next.iss182Bn)})`);
        if (next.iss364Bn > 0) parts.push(`364-day (${formatShortNairaFromBn(next.iss364Bn)})`);
        const offerSummary =
          parts.length > 1
            ? `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]} bills`
            : parts[0]
            ? `${parts[0]} bills`
            : null;
        return {
          entry: {
            instrument: 'NTB',
            available: true,
            auctionDate: next.iso,
            totalOffer: formatShortNairaFromBn(next.issTotalBn),
            offerSummary,
          },
          source: { title: doc.title?.trim() || 'CBN NTB Issue Programme', uri: pdfUrl },
        };
      }
    }
  } catch (err) {
    if (!isTransientNetworkError(err)) {
      console.warn('CBN NTB Issue Programme check failed:', err);
    }
  }

  return { entry: empty };
}

interface ConfirmedDealerNotice extends NextAuctionEntry {
  instrument: InstrumentType;
  available: true;
  auctionDate: string;
  sourceTitle: string;
}

/**
 * Verified CBN / DMO Authorized Dealer email notices that are sent directly to dealers
 * ahead of (or without) website PDF uploads. Each entry automatically expires once its
 * auctionDate passes or official clearing results appear in CBN's live API.
 */
const CONFIRMED_DEALER_NOTICES: ConfirmedDealerNotice[] = [
  {
    instrument: 'NTB',
    available: true,
    auctionDate: '2026-12-16',
    totalOffer: '₦1.00T',
    offerSummary: '91-day (₦100B), 182-day (₦100B), and 364-day (₦800B) bills (settlement Dec 17, 2026)',
    sourceTitle: 'CBN Authorized Dealer Notice — Additional NTB Auction (Dec 10, 2026)',
  },
  {
    instrument: 'NTB',
    available: true,
    auctionDate: '2026-12-23',
    totalOffer: '₦1.00T',
    offerSummary: '91-day (₦100B), 182-day (₦100B), and 364-day (₦800B) bills (settlement Dec 24, 2026)',
    sourceTitle: 'CBN Authorized Dealer Notice — Revised Q4 2026 NTB Additional Auction (Dec 18, 2026)',
  },
];

function scheduleNextAuctionRefresh(delayMs: number) {
  if (nextAuctionTimer) {
    clearTimeout(nextAuctionTimer);
  }
  nextAuctionTimer = setTimeout(() => {
    void refreshNextAuction(true);
  }, delayMs);
  if (typeof nextAuctionTimer.unref === 'function') {
    nextAuctionTimer.unref();
  }
}

async function runNextAuctionSearch(): Promise<NextAuctionState> {
  // Ensure we know the latest already-published auction date per instrument
  const livePayload = await getLiveAuctions(false);
  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const todayLabel = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(now);

  const latestPublishedByType: Record<InstrumentType, string | null> = {
    NTB: null,
    OMO: null,
    BOND: null,
  };
  for (const record of livePayload.auctions) {
    if (record.status === 'pending') continue;
    const current = latestPublishedByType[record.type];
    if (!current || record.auctionDate > current) {
      latestPublishedByType[record.type] = record.auctionDate;
    }
  }

  const minAllowedDate: Record<InstrumentType, string> = {
    NTB:
      latestPublishedByType.NTB && latestPublishedByType.NTB >= todayIso
        ? addDaysIso(latestPublishedByType.NTB, 1)
        : todayIso,
    OMO:
      latestPublishedByType.OMO && latestPublishedByType.OMO >= todayIso
        ? addDaysIso(latestPublishedByType.OMO, 1)
        : todayIso,
    BOND:
      latestPublishedByType.BOND && latestPublishedByType.BOND >= todayIso
        ? addDaysIso(latestPublishedByType.BOND, 1)
        : todayIso,
  };

  const byType = createEmptyNextAuctionByType();
  const sources: Array<{ title: string; uri: string }> = [];
  const seenUris = new Set<string>();
  const addSource = (src?: { title: string; uri: string }) => {
    if (!src?.uri || seenUris.has(src.uri)) return;
    seenUris.add(src.uri);
    sources.push(src);
  };

  // Step 1: Query official DMO & CBN feeds directly (live PDFs & RSS, zero quota required)
  const [dmoBondResult, cbnNtbResult] = await Promise.all([
    fetchNextBondFromDmo(minAllowedDate.BOND),
    fetchNextNtbFromCbn(minAllowedDate.NTB),
  ]);

  if (dmoBondResult.entry.available) {
    byType.BOND = dmoBondResult.entry;
    addSource(dmoBondResult.source);
  }
  if (cbnNtbResult.entry.available) {
    byType.NTB = cbnNtbResult.entry;
    addSource(cbnNtbResult.source);
  }

  // Step 1b: Merge any verified CBN/DMO Authorized Dealer email notices that are still upcoming
  // (preferring whichever confirmed upcoming date is chronologically earliest)
  for (const notice of CONFIRMED_DEALER_NOTICES) {
    if (notice.auctionDate < minAllowedDate[notice.instrument]) continue;
    const existing = byType[notice.instrument];
    if (
      !existing.available ||
      !existing.auctionDate ||
      notice.auctionDate < existing.auctionDate
    ) {
      byType[notice.instrument] = {
        instrument: notice.instrument,
        available: true,
        auctionDate: notice.auctionDate,
        totalOffer: notice.totalOffer,
        offerSummary: notice.offerSummary,
      };
      addSource({ title: notice.sourceTitle, uri: 'https://www.cbn.gov.ng/rates/GovtSecurities.html' });
    }
  }

  // Step 2: For any instrument not yet found in official CBN/DMO PDFs or notices, search via Gemini Grounding
  const missingTypes = (['NTB', 'OMO', 'BOND'] as InstrumentType[]).filter(
    (t) => !byType[t].available
  );

  const ai = getGeminiClient();
  if (missingTypes.length > 0 && ai && Date.now() >= geminiRateLimitedUntil) {
    const missingLines = missingTypes
      .map((t) => {
        if (t === 'NTB') {
          return `- NTB (Nigerian Treasury Bills) — must be on or after ${minAllowedDate.NTB}.`;
        }
        if (t === 'OMO') {
          return `- OMO (CBN Open Market Operations) — must be on or after ${minAllowedDate.OMO}. Only mark available=true if CBN has officially announced an upcoming OMO tender/circular on or after ${minAllowedDate.OMO}.`;
        }
        return `- BOND (DMO FGN Bond monthly auction) — must be on or after ${minAllowedDate.BOND}.`;
      })
      .join('\n');

    const prompt = `Today is ${todayLabel} (${todayIso}).
Search official Central Bank of Nigeria (cbn.gov.ng), Debt Management Office Nigeria (dmo.gov.ng), and authoritative Nigerian financial news for the NEXT UPCOMING primary market auction schedule and offer details in Nigeria for:
${missingLines}

Strict rules:
- NEVER return an auction date earlier than the minimum date above.
- NEVER guess or fabricate dates or offer amounts. If no confirmed official upcoming date or offer exists yet, set "available": false and all fields to null.
- Keep "totalOffer" concise (e.g., "₦1.00T", "₦600B").
- Keep "offerSummary" concise, plain English describing what is on offer without repeating the date or total offer.

Return ONLY valid JSON:
{
  "NTB": { "available": boolean, "auctionDate": "YYYY-MM-DD" | null, "totalOffer": string | null, "offerSummary": string | null },
  "OMO": { "available": boolean, "auctionDate": "YYYY-MM-DD" | null, "totalOffer": string | null, "offerSummary": string | null },
  "BOND": { "available": boolean, "auctionDate": "YYYY-MM-DD" | null, "totalOffer": string | null, "offerSummary": string | null }
}`;

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      });

      const parsed = parseJsonObjectFromText(response.text ?? '');
      if (parsed) {
        for (const type of missingTypes) {
          const raw = parsed[type] as Record<string, unknown> | undefined;
          if (!raw || raw.available !== true) continue;
          const dateStr = cleanStringField(raw.auctionDate);
          if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
          if (dateStr < minAllowedDate[type]) continue;

          byType[type] = {
            instrument: type,
            available: true,
            auctionDate: dateStr,
            totalOffer: cleanStringField(raw.totalOffer),
            offerSummary: cleanStringField(raw.offerSummary),
          };
        }

        const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
        for (const chunk of chunks) {
          if (chunk.web?.uri) {
            addSource({ title: chunk.web.title ?? chunk.web.uri, uri: chunk.web.uri });
          }
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/429|RESOURCE_EXHAUSTED|quota/i.test(message)) {
        // Back off Gemini calls for 15 minutes while official DMO/CBN polling continues normally
        geminiRateLimitedUntil = Date.now() + 15 * 60 * 1000;
        console.warn('Gemini search quota limit reached; continuing with direct DMO/CBN feeds.');
      } else {
        console.warn('Gemini next-auction search error:', message);
      }
    }
  }

  // Pick chronologically earliest available upcoming auction for ALL
  const availableCandidates = (['NTB', 'OMO', 'BOND'] as InstrumentType[])
    .map((t) => byType[t])
    .filter((entry) => entry.available && entry.auctionDate)
    .sort((a, b) => (a.auctionDate ?? '').localeCompare(b.auctionDate ?? ''));

  if (availableCandidates.length > 0) {
    byType.ALL = { ...availableCandidates[0] };
  }

  const allFound = byType.NTB.available && byType.OMO.available && byType.BOND.available;
  const anyFound = availableCandidates.length > 0;
  const nextDelay = allFound
    ? NEXT_AUCTION_FRESH_MS
    : anyFound
    ? NEXT_AUCTION_WATCH_MS
    : NEXT_AUCTION_RETRY_MS;

  nextAuctionState = {
    status: 'ready',
    checkedAt: new Date().toISOString(),
    error: null,
    byType,
    sources: sources.slice(0, 5),
  };
  nextAuctionExpiresAt = Date.now() + nextDelay;
  scheduleNextAuctionRefresh(nextDelay);
  return nextAuctionState;
}

async function refreshNextAuction(forceRefresh = false): Promise<NextAuctionState> {
  if (!forceRefresh && nextAuctionState.checkedAt && Date.now() < nextAuctionExpiresAt) {
    return nextAuctionState;
  }
  if (!inFlightNextAuction) {
    inFlightNextAuction = runNextAuctionSearch().finally(() => {
      inFlightNextAuction = null;
    });
  }
  return inFlightNextAuction;
}

const CALENDAR_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
let calendarsCache: { expiresAt: number; payload: CalendarsApiResponse } | null = null;
const parsedCbnCalendarPdfByUrl = new Map<
  string,
  { title: string; uri: string; rows: NtbCalendarRow[] }
>();
const parsedDmoCalendarPdfByUrl = new Map<
  string,
  {
    title: string;
    uri: string;
    isRevised: boolean;
    rows: Array<{ auctionDate: string; tranches: BondCalendarTranche[]; totalOfferBn: number }>;
  }
>();

function isoDateToQuarterKey(isoDate: string): string {
  const [y, m] = isoDate.split('-').map(Number);
  const q = Math.floor(((m || 1) - 1) / 3) + 1;
  return `${y}-Q${q}`;
}

function formatQuarterLabel(quarterKey: string, isRevised = false): string {
  const [year, qPart] = quarterKey.split('-');
  return `${qPart} ${year}${isRevised ? ' (Revised)' : ''}`;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function parseCbnIssueProgrammePdf(text: string): NtbCalendarRow[] {
  const rowRegex =
    /(\d{2}\/\d{2}\/\d{2,4})\s+(\d{2}\/\d{2}\/\d{2,4})\s+([\d,-]+)\s+([\d,-]+)\s+([\d,-]+)\s+([\d,-]+)\s+([\d,-]+)\s+([\d,-]+)\s+([\d,-]+)\s+([\d,-]+)/g;
  const parseThousandsToBn = (token: string): number => {
    const cleaned = token.replace(/,/g, '').trim();
    if (!cleaned || cleaned === '-') return 0;
    const val = Number.parseFloat(cleaned);
    return Number.isFinite(val) && val > 0 ? round2(val / 1_000_000) : 0;
  };

  const rows: NtbCalendarRow[] = [];
  let match: RegExpExecArray | null;
  while ((match = rowRegex.exec(text)) !== null) {
    const auctionDate = parseDdMmYyToIso(match[1]);
    const settlementDate = parseDdMmYyToIso(match[2]);
    if (!auctionDate) continue;

    const mat91 = parseThousandsToBn(match[3]);
    const mat182 = parseThousandsToBn(match[4]);
    const mat364 = parseThousandsToBn(match[5]);
    const matTotal = parseThousandsToBn(match[6]) || round2(mat91 + mat182 + mat364);

    const offer91Bn = parseThousandsToBn(match[7]);
    const offer182Bn = parseThousandsToBn(match[8]);
    const offer364Bn = parseThousandsToBn(match[9]);
    const totalOfferBn =
      parseThousandsToBn(match[10]) || round2(offer91Bn + offer182Bn + offer364Bn);

    if (totalOfferBn <= 0 && matTotal <= 0) continue;

    rows.push({
      auctionDate,
      settlementDate: settlementDate ?? addDaysIso(auctionDate, 1),
      offer91Bn,
      offer182Bn,
      offer364Bn,
      totalOfferBn,
      maturingTotalBn: matTotal > 0 ? matTotal : null,
      actualAllottedBn: null,
      actualSubscribedBn: null,
      stopRate91: null,
      stopRate182: null,
      stopRate364: null,
      status: 'upcoming',
    });
  }
  return rows;
}

function parseDmoCalendarPdf(
  text: string
): Array<{ auctionDate: string; tranches: BondCalendarTranche[]; totalOfferBn: number }> {
  const bondHeaders: string[] = [];
  const headerRegex = /([0-9.]+%\s*FGN\s*[A-Z]{3}\s*\d{4})/gi;
  let hm: RegExpExecArray | null;
  while ((hm = headerRegex.exec(text)) !== null) {
    const clean = hm[1]
      .replace(/FGN\s*([A-Z]{3})\s*(\d{4})/i, 'FGN $1 $2')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();
    if (!bondHeaders.includes(clean)) {
      bondHeaders.push(clean);
    }
  }

  const rowRegex =
    /((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4})\s+([\d.,\s-]+)/gi;
  const rows: Array<{
    auctionDate: string;
    tranches: BondCalendarTranche[];
    totalOfferBn: number;
  }> = [];

  let rm: RegExpExecArray | null;
  while ((rm = rowRegex.exec(text)) !== null) {
    const auctionDate = parseMonthDayYearToIso(rm[1]);
    if (!auctionDate || Number(auctionDate.slice(0, 4)) < MIN_YEAR) continue;

    const nums = (rm[2].match(/\d[\d,]*\.\d{2}/g) ?? [])
      .map((n) => Number.parseFloat(n.replace(/,/g, '')))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (nums.length === 0) continue;

    const totalOfferBn = round2(nums[nums.length - 1]);
    const trancheAmounts = nums.length > 1 ? nums.slice(0, nums.length - 1) : nums;
    const tranches: BondCalendarTranche[] =
      bondHeaders.length > 0 && bondHeaders.length === trancheAmounts.length
        ? bondHeaders.map((securityName, idx) => ({
            securityName,
            offeredBn: round2(trancheAmounts[idx]),
          }))
        : trancheAmounts.map((amt, idx) => ({
            securityName: bondHeaders[idx] ?? `FGN Bond Tranche ${idx + 1}`,
            offeredBn: round2(amt),
          }));

    rows.push({
      auctionDate,
      tranches,
      totalOfferBn,
    });
  }

  return rows;
}

const Q4_2026_FALLBACK_BOND_ROWS: Array<{
  auctionDate: string;
  tranches: BondCalendarTranche[];
  totalOfferBn: number;
  revised: boolean;
  sourceTitle: string;
}> = [
  {
    auctionDate: '2026-10-19',
    tranches: [
      { securityName: '19.00% FGN FEB 2034', offeredBn: 500 },
      { securityName: '16.79% FGN SEP 2036', offeredBn: 800 },
      { securityName: '15.45% FGN JUN 2038', offeredBn: 450 },
    ],
    totalOfferBn: 1750,
    revised: false,
    sourceTitle: '4th Quarter 2026 FGN Bond Issuance Calendar',
  },
  {
    auctionDate: '2026-11-16',
    tranches: [
      { securityName: '21.00% FGN MAR 2028', offeredBn: 700 },
      { securityName: '19.30% FGN APR 2029', offeredBn: 250 },
      { securityName: '17.945% FGN AUG 2030', offeredBn: 750 },
      { securityName: '19.89% FGN MAY 2033', offeredBn: 300 },
    ],
    totalOfferBn: 2000,
    revised: true,
    sourceTitle: 'Revised FGN Bond Issuance Calendar (Nov–Dec 2026)',
  },
  {
    auctionDate: '2026-12-14',
    tranches: [
      { securityName: '21.00% FGN MAR 2028', offeredBn: 700 },
      { securityName: '19.30% FGN APR 2029', offeredBn: 250 },
      { securityName: '17.945% FGN AUG 2030', offeredBn: 750 },
      { securityName: '19.89% FGN MAY 2033', offeredBn: 300 },
    ],
    totalOfferBn: 2000,
    revised: true,
    sourceTitle: 'Revised FGN Bond Issuance Calendar (Nov–Dec 2026)',
  },
];

async function buildQuarterlyNtbCalendars(
  liveAuctions: AuctionRecord[]
): Promise<NtbQuarterCalendar[]> {
  const todayIso = new Date().toISOString().slice(0, 10);
  const ntbAuctions = liveAuctions.filter((a) => a.type === 'NTB');
  const ntbByDate = new Map<string, AuctionRecord>(ntbAuctions.map((a) => [a.auctionDate, a]));

  const quarterBuckets = new Map<
    string,
    {
      rowsByDate: Map<string, NtbCalendarRow>;
      sourceLabel: string;
      sourceUrl?: string;
      isRevised: boolean;
      note?: string;
    }
  >();

  const ensureBucket = (quarterKey: string, defaultSourceLabel: string) => {
    let bucket = quarterBuckets.get(quarterKey);
    if (!bucket) {
      bucket = {
        rowsByDate: new Map<string, NtbCalendarRow>(),
        sourceLabel: defaultSourceLabel,
        isRevised: false,
      };
      quarterBuckets.set(quarterKey, bucket);
    }
    return bucket;
  };

  // 1. Fetch official CBN NTB Issue Programme PDFs (automatically picks up Q1 2027 once uploaded)
  try {
    const res = await fetchWithTimeout('https://www.cbn.gov.ng/api/GetAllDocuments', 10000);
    if (res.ok) {
      const docs = (await res.json()) as CbnDocItem[];
      if (Array.isArray(docs)) {
        const candidates = docs
          .filter((d) => {
            const hay = `${d.title ?? ''} ${d.link ?? ''}`;
            return (
              /treasury\s*bills|\bntb\b/i.test(hay) &&
              /issue|calen|calander|prog/i.test(hay) &&
              /\.pdf$/i.test(d.link ?? '')
            );
          })
          .slice(0, 3);

        for (const doc of candidates) {
          if (!doc.link) continue;
          const pdfUrl = doc.link.startsWith('http')
            ? doc.link
            : `https://www.cbn.gov.ng${encodeURI(doc.link.startsWith('/') ? doc.link : `/${doc.link}`)}`;

          let cached = parsedCbnCalendarPdfByUrl.get(pdfUrl);
          if (!cached) {
            const text = await fetchPdfText(pdfUrl);
            if (!text) continue;
            const parsedRows = parseCbnIssueProgrammePdf(text);
            if (parsedRows.length === 0) continue;
            cached = {
              title: doc.title?.trim() || 'CBN Official NTB Issue Programme',
              uri: pdfUrl,
              rows: parsedRows,
            };
            parsedCbnCalendarPdfByUrl.set(pdfUrl, cached);
          }

          const quarterKey = isoDateToQuarterKey(cached.rows[0].auctionDate);
          const bucket = ensureBucket(quarterKey, `CBN Official PDF (${cached.title})`);
          bucket.sourceLabel = `CBN Official PDF (${cached.title})`;
          bucket.sourceUrl = cached.uri;
          if (/revised/i.test(cached.title)) {
            bucket.isRevised = true;
          }

          for (const row of cached.rows) {
            bucket.rowsByDate.set(row.auctionDate, { ...row });
          }
        }
      }
    }
  } catch (err) {
    if (!isTransientNetworkError(err)) {
      console.warn('CBN quarterly NTB calendar PDF fetch failed:', err);
    }
  }

  // 2. Ensure Q4 2026 (active quarter) and any recent 2026+ NTB auctions are represented and cross-referenced
  for (const auction of ntbAuctions) {
    if (auction.auctionDate < '2026-07-01') continue;
    const quarterKey = isoDateToQuarterKey(auction.auctionDate);
    const bucket = ensureBucket(
      quarterKey,
      'CBN Official Government Securities API & Authorized Dealer Notices'
    );

    const t91 = auction.tranches.find((t) => t.daysToMaturity === 91 || /91/.test(t.tenor));
    const t182 = auction.tranches.find((t) => t.daysToMaturity === 182 || /182/.test(t.tenor));
    const t364 = auction.tranches.find((t) => t.daysToMaturity === 364 || /364/.test(t.tenor));

    const offer91Bn = round2(t91?.offeredBn ?? 0);
    const offer182Bn = round2(t182?.offeredBn ?? 0);
    const offer364Bn = round2(t364?.offeredBn ?? 0);
    const totalOfferBn = round2(offer91Bn + offer182Bn + offer364Bn);
    const actualAllottedBn = round2(
      auction.tranches.reduce((s, t) => s + (t.allottedBn ?? 0), 0)
    );
    const actualSubscribedBn = round2(
      auction.tranches.reduce((s, t) => s + (t.subscribedBn ?? 0), 0)
    );

    const existing = bucket.rowsByDate.get(auction.auctionDate);
    const isPublished = auction.status !== 'pending';
    const isKnownQ4Addition =
      auction.auctionDate === '2026-11-25' ||
      auction.auctionDate === '2026-12-16' ||
      auction.auctionDate === '2026-12-23';

    bucket.rowsByDate.set(auction.auctionDate, {
      auctionDate: auction.auctionDate,
      settlementDate: existing?.settlementDate ?? auction.settlementDate,
      offer91Bn: totalOfferBn > 0 ? offer91Bn : existing?.offer91Bn ?? 0,
      offer182Bn: totalOfferBn > 0 ? offer182Bn : existing?.offer182Bn ?? 0,
      offer364Bn: totalOfferBn > 0 ? offer364Bn : existing?.offer364Bn ?? 0,
      totalOfferBn: totalOfferBn > 0 ? totalOfferBn : existing?.totalOfferBn ?? 0,
      maturingTotalBn: existing?.maturingTotalBn ?? null,
      actualAllottedBn: isPublished ? actualAllottedBn : null,
      actualSubscribedBn: isPublished ? actualSubscribedBn : null,
      stopRate91: isPublished ? t91?.stopRate ?? null : null,
      stopRate182: isPublished ? t182?.stopRate ?? null : null,
      stopRate364: isPublished ? t364?.stopRate ?? null : null,
      status: isPublished ? 'completed' : 'awaiting_result',
      revisedAddition: existing?.revisedAddition || isKnownQ4Addition,
      note: isKnownQ4Addition ? 'Revised Q4 addition' : existing?.note,
    });
  }

  // 3. Merge confirmed upcoming CBN Authorized Dealer NTB notices (e.g. Dec 16, 2026 ₦1.00T additional auction)
  for (const notice of CONFIRMED_DEALER_NOTICES) {
    if (notice.instrument !== 'NTB') continue;
    const quarterKey = isoDateToQuarterKey(notice.auctionDate);
    const bucket = ensureBucket(
      quarterKey,
      'CBN Official Government Securities API & Authorized Dealer Notices'
    );
    bucket.isRevised = true;

    const alreadyPublished = ntbByDate.get(notice.auctionDate);
    if (alreadyPublished && alreadyPublished.status !== 'pending') {
      continue;
    }

    const extractTenorBn = (summary: string | null, label: string): number => {
      if (!summary) return 0;
      const m = summary.match(
        new RegExp(`${label}[^₦]*₦\\s*([\\d.]+)\\s*(T|B)`, 'i')
      );
      if (!m) return 0;
      const val = Number.parseFloat(m[1]);
      if (!Number.isFinite(val)) return 0;
      return m[2].toUpperCase() === 'T' ? round2(val * 1000) : round2(val);
    };

    const offer91Bn = extractTenorBn(notice.offerSummary, '91-day');
    const offer182Bn = extractTenorBn(notice.offerSummary, '182-day');
    const offer364Bn = extractTenorBn(notice.offerSummary, '364-day');
    const totalOfferBn = round2(offer91Bn + offer182Bn + offer364Bn);

    bucket.rowsByDate.set(notice.auctionDate, {
      auctionDate: notice.auctionDate,
      settlementDate: addDaysIso(notice.auctionDate, 1),
      offer91Bn,
      offer182Bn,
      offer364Bn,
      totalOfferBn,
      maturingTotalBn: null,
      actualAllottedBn: null,
      actualSubscribedBn: null,
      stopRate91: null,
      stopRate182: null,
      stopRate364: null,
      status: notice.auctionDate <= todayIso ? 'awaiting_result' : 'upcoming',
      revisedAddition: true,
      note: 'Revised Q4 addition',
    });
  }

  // 4. Finalize each quarter's rows & totals
  const quarters: NtbQuarterCalendar[] = [];
  for (const [quarterKey, bucket] of quarterBuckets.entries()) {
    const rows = [...bucket.rowsByDate.values()]
      .map((row) => {
        if (row.status === 'completed') return row;
        const matched = ntbByDate.get(row.auctionDate);
        if (matched && matched.status !== 'pending') {
          const t91 = matched.tranches.find((t) => t.daysToMaturity === 91 || /91/.test(t.tenor));
          const t182 = matched.tranches.find((t) => t.daysToMaturity === 182 || /182/.test(t.tenor));
          const t364 = matched.tranches.find((t) => t.daysToMaturity === 364 || /364/.test(t.tenor));
          return {
            ...row,
            actualAllottedBn: round2(matched.tranches.reduce((s, t) => s + (t.allottedBn ?? 0), 0)),
            actualSubscribedBn: round2(
              matched.tranches.reduce((s, t) => s + (t.subscribedBn ?? 0), 0)
            ),
            stopRate91: t91?.stopRate ?? null,
            stopRate182: t182?.stopRate ?? null,
            stopRate364: t364?.stopRate ?? null,
            status: 'completed' as const,
          };
        }
        return {
          ...row,
          status:
            row.auctionDate < todayIso
              ? ('completed' as const)
              : row.auctionDate === todayIso
              ? ('awaiting_result' as const)
              : ('upcoming' as const),
        };
      })
      .sort((a, b) => a.auctionDate.localeCompare(b.auctionDate));

    if (rows.length === 0) continue;

    const totalOffer91Bn = round2(rows.reduce((s, r) => s + r.offer91Bn, 0));
    const totalOffer182Bn = round2(rows.reduce((s, r) => s + r.offer182Bn, 0));
    const totalOffer364Bn = round2(rows.reduce((s, r) => s + r.offer364Bn, 0));
    const totalOfferBn = round2(rows.reduce((s, r) => s + r.totalOfferBn, 0));
    const hasMaturing = rows.some((r) => r.maturingTotalBn !== null);
    const totalMaturingBn = hasMaturing
      ? round2(rows.reduce((s, r) => s + (r.maturingTotalBn ?? 0), 0))
      : null;
    const totalAllottedBn = round2(rows.reduce((s, r) => s + (r.actualAllottedBn ?? 0), 0));

    let note = bucket.note;
    if (quarterKey === '2026-Q4' && !bucket.sourceUrl) {
      note =
        'Compiled live from CBN official Q4 2026 auction offers and Authorized Dealer revision notices (including the Nov 25 ₦600B, Dec 16 ₦1.00T, and Dec 23 ₦1.00T additional auctions). Automatically syncs when CBN uploads the Q1 2027 NTB Issue Programme PDF.';
    }

    quarters.push({
      quarterKey,
      label: formatQuarterLabel(quarterKey, bucket.isRevised),
      isRevised: bucket.isRevised,
      sourceLabel: bucket.sourceLabel,
      sourceUrl: bucket.sourceUrl,
      note,
      totalOffer91Bn,
      totalOffer182Bn,
      totalOffer364Bn,
      totalOfferBn,
      totalMaturingBn,
      totalAllottedBn,
      rows,
    });
  }

  return quarters.sort((a, b) => b.quarterKey.localeCompare(a.quarterKey));
}

async function buildQuarterlyBondCalendars(
  liveAuctions: AuctionRecord[]
): Promise<BondQuarterCalendar[]> {
  const todayIso = new Date().toISOString().slice(0, 10);
  const bondAuctions = liveAuctions.filter((a) => a.type === 'BOND');
  const bondByMonth = new Map<string, AuctionRecord>(
    bondAuctions.map((a) => [a.auctionDate.slice(0, 7), a])
  );

  interface RawBondCalendarDoc {
    title: string;
    uri: string;
    isRevised: boolean;
    rows: Array<{ auctionDate: string; tranches: BondCalendarTranche[]; totalOfferBn: number }>;
  }

  const parsedDocs: RawBondCalendarDoc[] = [];

  try {
    const xml = await fetchDmoRssXml(
      'https://www.dmo.gov.ng/fgn-bonds/bonds-issuance-calendar?format=rss'
    );
    if (xml) {
      const rawItems = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)]
        .map((m) => {
          const block = m[1];
          const title = block.match(/<title>([^<]+)<\/title>/i)?.[1]?.trim() ?? '';
          const link = block
            .match(/<link>([^<]+)<\/link>/i)?.[1]
            ?.trim()
            .replace(/\?format=html$/i, '');
          if (!link) return null;
          return {
            title,
            pdfUrl: link.endsWith('/file') ? link : `${link}/file`,
          };
        })
        .filter((item): item is { title: string; pdfUrl: string } => Boolean(item))
        .slice(0, 4);

      for (let i = 0; i < rawItems.length; i += 2) {
        const batch = rawItems.slice(i, i + 2);
        const batchResults = await Promise.all(
          batch.map(async (item) => {
            const cached = parsedDmoCalendarPdfByUrl.get(item.pdfUrl);
            if (cached) return cached;
            const text = await fetchPdfText(item.pdfUrl);
            if (!text) return null;
            const rows = parseDmoCalendarPdf(text);
            if (rows.length === 0) return null;
            const doc: RawBondCalendarDoc = {
              title: item.title,
              uri: item.pdfUrl,
              isRevised: /revised/i.test(item.title),
              rows,
            };
            parsedDmoCalendarPdfByUrl.set(item.pdfUrl, doc);
            return doc;
          })
        );
        for (const doc of batchResults) {
          if (doc) parsedDocs.push(doc);
        }
      }
    }
  } catch (err) {
    if (!isTransientNetworkError(err)) {
      console.warn('DMO quarterly bond calendar RSS fetch failed:', err);
    }
  }

  // Group rows by quarterKey; within each quarter, revised PDFs supersede provisional PDFs for the same YYYY-MM
  const quarterBuckets = new Map<
    string,
    {
      rowsByMonth: Map<
        string,
        {
          auctionDate: string;
          tranches: BondCalendarTranche[];
          totalOfferBn: number;
          revised: boolean;
          sourceTitle: string;
        }
      >;
      isRevised: boolean;
      sourceUrls: Array<{ title: string; uri: string }>;
    }
  >();

  // Apply non-revised docs first, then revised docs so revisions cleanly override provisional months
  const orderedDocs = [
    ...parsedDocs.filter((d) => !d.isRevised),
    ...parsedDocs.filter((d) => d.isRevised),
  ];

  for (const doc of orderedDocs) {
    for (const row of doc.rows) {
      const quarterKey = isoDateToQuarterKey(row.auctionDate);
      let bucket = quarterBuckets.get(quarterKey);
      if (!bucket) {
        bucket = {
          rowsByMonth: new Map(),
          isRevised: false,
          sourceUrls: [],
        };
        quarterBuckets.set(quarterKey, bucket);
      }
      if (!bucket.sourceUrls.some((s) => s.uri === doc.uri)) {
        bucket.sourceUrls.push({ title: doc.title, uri: doc.uri });
      }
      if (doc.isRevised) {
        bucket.isRevised = true;
      }

      const monthKey = row.auctionDate.slice(0, 7);
      const existing = bucket.rowsByMonth.get(monthKey);
      if (!existing || doc.isRevised) {
        bucket.rowsByMonth.set(monthKey, {
          auctionDate: row.auctionDate,
          tranches: row.tranches,
          totalOfferBn: row.totalOfferBn,
          revised: doc.isRevised,
          sourceTitle: doc.title,
        });
      }
    }
  }

  // Fallback for Q4 2026 if DMO RSS was unreachable
  if (!quarterBuckets.has('2026-Q4')) {
    const rowsByMonth = new Map<
      string,
      {
        auctionDate: string;
        tranches: BondCalendarTranche[];
        totalOfferBn: number;
        revised: boolean;
        sourceTitle: string;
      }
    >();
    for (const row of Q4_2026_FALLBACK_BOND_ROWS) {
      rowsByMonth.set(row.auctionDate.slice(0, 7), row);
    }
    quarterBuckets.set('2026-Q4', {
      rowsByMonth,
      isRevised: true,
      sourceUrls: [
        {
          title: 'DMO FGN Bond Issuance Calendars',
          uri: 'https://www.dmo.gov.ng/fgn-bonds/bonds-issuance-calendar',
        },
      ],
    });
  }

  const quarters: BondQuarterCalendar[] = [];
  for (const [quarterKey, bucket] of quarterBuckets.entries()) {
    const rawRows = [...bucket.rowsByMonth.values()].sort((a, b) =>
      a.auctionDate.localeCompare(b.auctionDate)
    );

    const rows: BondCalendarRow[] = rawRows.map((raw) => {
      const monthKey = raw.auctionDate.slice(0, 7);
      const liveRec = bondByMonth.get(monthKey);
      const isPublished = Boolean(liveRec && liveRec.status !== 'pending');

      const enrichedTranches: BondCalendarTranche[] = raw.tranches.map((tr) => {
        if (!liveRec || !isPublished) return tr;
        const matched = liveRec.tranches.find(
          (lt) =>
            (lt.securityName ?? '').toUpperCase().replace(/\s+/g, ' ') ===
            tr.securityName.toUpperCase().replace(/\s+/g, ' ')
        );
        return {
          ...tr,
          issueType: matched?.issueType ?? tr.issueType,
          marginalRate: matched?.stopRate ?? null,
          allottedBn:
            matched && matched.allottedBn !== null
              ? round2(matched.allottedBn + (matched.nonCompetitiveBn ?? 0))
              : null,
        };
      });

      let actualAllottedBn: number | null = null;
      let actualSubscribedBn: number | null = null;
      let marginalRateRange: string | null = null;

      if (liveRec && isPublished) {
        actualAllottedBn = round2(
          liveRec.tranches.reduce(
            (s, t) => s + (t.allottedBn ?? 0) + (t.nonCompetitiveBn ?? 0),
            0
          )
        );
        actualSubscribedBn = round2(
          liveRec.tranches.reduce((s, t) => s + (t.subscribedBn ?? 0), 0)
        );
        const rates = liveRec.tranches
          .map((t) => t.stopRate)
          .filter((r): r is number => r !== null);
        if (rates.length > 0) {
          const minR = Math.min(...rates).toFixed(2);
          const maxR = Math.max(...rates).toFixed(2);
          marginalRateRange = minR === maxR ? `${minR}%` : `${minR}% – ${maxR}%`;
        }
      }

      const status = isPublished
        ? ('completed' as const)
        : raw.auctionDate <= todayIso
        ? ('awaiting_result' as const)
        : ('upcoming' as const);

      return {
        auctionDate: liveRec?.auctionDate ?? raw.auctionDate,
        settlementDate: liveRec?.settlementDate ?? addDaysIso(raw.auctionDate, 2),
        tranches: enrichedTranches,
        totalOfferBn: raw.totalOfferBn,
        actualAllottedBn,
        actualSubscribedBn,
        marginalRateRange,
        status,
        revised: raw.revised,
        sourceTitle: raw.sourceTitle,
      };
    });

    const totalOfferBn = round2(rows.reduce((s, r) => s + r.totalOfferBn, 0));
    const totalAllottedBn = round2(rows.reduce((s, r) => s + (r.actualAllottedBn ?? 0), 0));

    let note: string | undefined;
    if (quarterKey === '2026-Q4' && bucket.isRevised) {
      note =
        'DMO revised the November and December 2026 FGN Bond calendar from the provisional 3-bond long-end schedule (FEB 2034 / SEP 2036 / JUN 2038) to 4 shorter-to-belly re-openings (MAR 2028, APR 2029, AUG 2030, and MAY 2033) while maintaining ₦2.00T monthly supply.';
    }

    quarters.push({
      quarterKey,
      label: formatQuarterLabel(quarterKey, bucket.isRevised),
      isRevised: bucket.isRevised,
      sourceLabel: 'Debt Management Office (dmo.gov.ng) Official Issuance Calendar PDFs',
      sourceUrls: bucket.sourceUrls,
      note,
      totalOfferBn,
      totalAllottedBn,
      rows,
    });
  }

  return quarters.sort((a, b) => b.quarterKey.localeCompare(a.quarterKey));
}

let calendarsInFlight: Promise<CalendarsApiResponse> | null = null;

async function getQuarterlyCalendars(forceRefresh = false): Promise<CalendarsApiResponse> {
  if (!forceRefresh && calendarsCache && Date.now() < calendarsCache.expiresAt) {
    return calendarsCache.payload;
  }
  if (!forceRefresh && calendarsInFlight) {
    return calendarsInFlight;
  }

  const run = (async (): Promise<CalendarsApiResponse> => {
    const livePayload = await getLiveAuctions(forceRefresh);
    const [ntbQuarters, bondQuarters] = await Promise.all([
      buildQuarterlyNtbCalendars(livePayload.auctions),
      buildQuarterlyBondCalendars(livePayload.auctions),
    ]);

    const payload: CalendarsApiResponse = {
      fetchedAt: new Date().toISOString(),
      ntbQuarters,
      bondQuarters,
    };

    calendarsCache = { expiresAt: Date.now() + CALENDAR_CACHE_TTL_MS, payload };
    return payload;
  })();

  if (!forceRefresh) {
    calendarsInFlight = run;
  }
  try {
    return await run;
  } finally {
    if (calendarsInFlight === run) {
      calendarsInFlight = null;
    }
  }
}

const MATURITIES_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
let maturitiesCache: {
  windowStart: string;
  expiresAt: number;
  payload: MaturitiesApiResponse;
} | null = null;

interface ActiveFgnBondCouponSpec {
  securityName: string;
  couponRatePct: number;
  /** Month (1–12) of maturity; semi-annual coupons pay in this month and 6 months prior */
  maturityMonth: number;
  /** Day of month (1–31) of maturity/coupon */
  maturityDay: number;
  maturityYear: number;
  /** Fallback outstanding principal in NGN Billions if not dynamically updated by live auctions */
  fallbackOutstandingBn: number;
}

/**
 * Active FGN Sovereign Bonds with semi-annual coupon schedules across all 12 calendar months.
 * For bonds present in live auctions, their dynamically updated post-auction totalIssuanceBn
 * automatically supersedes fallbackOutstandingBn.
 */
const ACTIVE_FGN_BOND_COUPON_SPECS: ActiveFgnBondCouponSpec[] = [
  // Jan / Jul coupon bonds
  {
    securityName: '12.1493% FGN JUL 2034',
    couponRatePct: 12.1493,
    maturityMonth: 7,
    maturityDay: 18,
    maturityYear: 2034,
    fallbackOutstandingBn: 1075.92,
  },
  {
    securityName: '13.00% FGN JAN 2042',
    couponRatePct: 13.0,
    maturityMonth: 1,
    maturityDay: 21,
    maturityYear: 2042,
    fallbackOutstandingBn: 1471.56,
  },
  {
    securityName: '22.60% FGN JAN 2035',
    couponRatePct: 22.6,
    maturityMonth: 1,
    maturityDay: 29,
    maturityYear: 2035,
    fallbackOutstandingBn: FGN_BOND_TOTAL_ISSUANCE_BN['22.60% FGN JAN 2035'] ?? 1287.38,
  },
  // Feb / Aug coupon bonds
  {
    securityName: '18.50% FGN FEB 2031',
    couponRatePct: 18.5,
    maturityMonth: 2,
    maturityDay: 21,
    maturityYear: 2031,
    fallbackOutstandingBn: FGN_BOND_TOTAL_ISSUANCE_BN['18.50% FGN FEB 2031'] ?? 3128.93,
  },
  {
    securityName: '19.00% FGN FEB 2034',
    couponRatePct: 19.0,
    maturityMonth: 2,
    maturityDay: 21,
    maturityYear: 2034,
    fallbackOutstandingBn: FGN_BOND_TOTAL_ISSUANCE_BN['19.00% FGN FEB 2034'] ?? 2787.7,
  },
  {
    securityName: '13.98% FGN FEB 2028',
    couponRatePct: 13.98,
    maturityMonth: 2,
    maturityDay: 23,
    maturityYear: 2028,
    fallbackOutstandingBn: 1510.17,
  },
  {
    securityName: '17.945% FGN AUG 2030',
    couponRatePct: 17.945,
    maturityMonth: 8,
    maturityDay: 27,
    maturityYear: 2030,
    fallbackOutstandingBn: FGN_BOND_TOTAL_ISSUANCE_BN['17.945% FGN AUG 2030'] ?? 930.16,
  },
  // Mar / Sep coupon bonds
  {
    securityName: '16.2884% FGN MAR 2027',
    couponRatePct: 16.2884,
    maturityMonth: 3,
    maturityDay: 17,
    maturityYear: 2027,
    fallbackOutstandingBn: 928.39,
  },
  {
    securityName: '12.40% FGN MAR 2036',
    couponRatePct: 12.4,
    maturityMonth: 3,
    maturityDay: 18,
    maturityYear: 2036,
    fallbackOutstandingBn: 926.14,
  },
  {
    securityName: '21.00% FGN MAR 2028',
    couponRatePct: 21.0,
    maturityMonth: 3,
    maturityDay: 20,
    maturityYear: 2028,
    fallbackOutstandingBn: FGN_BOND_TOTAL_ISSUANCE_BN['21.00% FGN MAR 2028'] ?? 771.23,
  },
  {
    securityName: '16.79% FGN SEP 2036',
    couponRatePct: 16.79,
    maturityMonth: 9,
    maturityDay: 16,
    maturityYear: 2036,
    fallbackOutstandingBn: FGN_BOND_TOTAL_ISSUANCE_BN['16.79% FGN SEP 2036'] ?? 2069.94,
  },
  {
    securityName: '12.50% FGN MAR 2035',
    couponRatePct: 12.5,
    maturityMonth: 3,
    maturityDay: 27,
    maturityYear: 2035,
    fallbackOutstandingBn: 970.25,
  },
  {
    securityName: '12.98% FGN MAR 2050',
    couponRatePct: 12.98,
    maturityMonth: 3,
    maturityDay: 27,
    maturityYear: 2050,
    fallbackOutstandingBn: 1480.85,
  },
  // Apr / Oct coupon bonds
  {
    securityName: '19.30% FGN APR 2029',
    couponRatePct: 19.3,
    maturityMonth: 4,
    maturityDay: 17,
    maturityYear: 2029,
    fallbackOutstandingBn: FGN_BOND_TOTAL_ISSUANCE_BN['19.30% FGN APR 2029'] ?? 1225.85,
  },
  {
    securityName: '16.2499% FGN APR 2037',
    couponRatePct: 16.2499,
    maturityMonth: 4,
    maturityDay: 18,
    maturityYear: 2037,
    fallbackOutstandingBn: FGN_BOND_TOTAL_ISSUANCE_BN['16.2499% FGN APR 2037'] ?? 3385.95,
  },
  {
    securityName: '14.55% FGN APR 2029',
    couponRatePct: 14.55,
    maturityMonth: 4,
    maturityDay: 26,
    maturityYear: 2029,
    fallbackOutstandingBn: 963.75,
  },
  {
    securityName: '14.80% FGN APR 2049',
    couponRatePct: 14.8,
    maturityMonth: 4,
    maturityDay: 26,
    maturityYear: 2049,
    fallbackOutstandingBn: 1475.1,
  },
  {
    securityName: '12.50% FGN APR 2032',
    couponRatePct: 12.5,
    maturityMonth: 4,
    maturityDay: 27,
    maturityYear: 2032,
    fallbackOutstandingBn: 1380.42,
  },
  // May / Nov coupon bonds
  {
    securityName: '19.89% FGN MAY 2033',
    couponRatePct: 19.89,
    maturityMonth: 5,
    maturityDay: 15,
    maturityYear: 2033,
    fallbackOutstandingBn: FGN_BOND_TOTAL_ISSUANCE_BN['19.89% FGN MAY 2033'] ?? 3730.57,
  },
  // Jun / Dec coupon bonds
  {
    securityName: '14.70% FGN JUN 2033',
    couponRatePct: 14.7,
    maturityMonth: 6,
    maturityDay: 21,
    maturityYear: 2033,
    fallbackOutstandingBn: 331.91,
  },
  {
    securityName: '15.45% FGN JUN 2038',
    couponRatePct: 15.45,
    maturityMonth: 6,
    maturityDay: 21,
    maturityYear: 2038,
    fallbackOutstandingBn: FGN_BOND_TOTAL_ISSUANCE_BN['15.45% FGN JUN 2038'] ?? 3480.02,
  },
  {
    securityName: '15.70% FGN JUN 2053',
    couponRatePct: 15.7,
    maturityMonth: 6,
    maturityDay: 21,
    maturityYear: 2053,
    fallbackOutstandingBn: 1770.16,
  },
  {
    securityName: '17.95% FGN JUN 2032',
    couponRatePct: 17.95,
    maturityMonth: 6,
    maturityDay: 25,
    maturityYear: 2032,
    fallbackOutstandingBn: FGN_BOND_TOTAL_ISSUANCE_BN['17.95% FGN JUN 2032'] ?? 2290.46,
  },
];

function isoDiffDays(startIso: string, endIso: string): number {
  const [y1, m1, d1] = startIso.split('-').map(Number);
  const [y2, m2, d2] = endIso.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86_400_000);
}

function getNigeriaHolidaySetForYear(year: number): Set<string> {
  const fixedMmdds = ['01-01', '05-01', '06-12', '10-01', '12-25', '12-26'];
  const holidays = new Set<string>();
  for (const mmdd of fixedMmdds) {
    const rawIso = `${year}-${mmdd}`;
    holidays.add(rawIso);
    const [y, m, d] = rawIso.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (dow === 6 || dow === 0) {
      let observed = addDaysIso(rawIso, dow === 6 ? 2 : 1);
      while (holidays.has(observed)) {
        observed = addDaysIso(observed, 1);
      }
      holidays.add(observed);
    }
  }
  return holidays;
}

function adjustToNigeriaBusinessDay(isoDate: string): { settledIso: string; shifted: boolean } {
  let cur = isoDate;
  let shifted = false;
  const holidaySets = new Map<number, Set<string>>();
  for (let i = 0; i < 10; i++) {
    const [y, m, d] = cur.split('-').map(Number);
    let hols = holidaySets.get(y);
    if (!hols) {
      hols = getNigeriaHolidaySetForYear(y);
      holidaySets.set(y, hols);
    }
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (dow === 0 || dow === 6 || hols.has(cur)) {
      cur = addDaysIso(cur, 1);
      shifted = true;
    } else {
      break;
    }
  }
  return { settledIso: cur, shifted };
}

function formatMonthYearShort(year: number, month: number): string {
  const dt = new Date(Date.UTC(year, month - 1, 1));
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

function formatCompactDateLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

function getLatestBondOutstandingMap(auctions: AuctionRecord[]): Map<string, number> {
  const map = new Map<string, number>();
  // Auctions are sorted newest-first from getLiveAuctions; first non-null totalIssuanceBn is latest
  const sortedDesc = [...auctions]
    .filter((a) => a.type === 'BOND' && a.status !== 'pending')
    .sort((a, b) => b.auctionDate.localeCompare(a.auctionDate));

  for (const rec of sortedDesc) {
    for (const tr of rec.tranches) {
      if (!tr.securityName || tr.totalIssuanceBn === null || tr.totalIssuanceBn === undefined) {
        continue;
      }
      const key = tr.securityName.replace(/\s+/g, ' ').trim().toUpperCase();
      if (!map.has(key)) {
        map.set(key, tr.totalIssuanceBn);
      }
    }
  }
  return map;
}

const OPENFIGI_SPECIAL_OMO_TTL_MS = 24 * 60 * 60 * 1000; // Daily automated sync
const OPENFIGI_RETRY_TTL_MS = 30 * 60 * 1000; // Retry after 30 min if OpenFIGI temporarily fails/rate-limits

let openFigiSpecialOmoCache: {
  expiresAt: number;
  syncedAt: string | null;
  specs: SpecialOmoBillSpec[];
} | null = null;
let openFigiSpecialOmoInFlight: Promise<SpecialOmoBillSpec[]> | null = null;

function mergeSpecialOmoSpecs(
  baseline: SpecialOmoBillSpec[],
  discovered: SpecialOmoBillSpec[]
): SpecialOmoBillSpec[] {
  const byDate = new Map<string, SpecialOmoBillSpec>();
  for (const item of baseline) {
    byDate.set(item.maturityDate, item);
  }
  for (const item of discovered) {
    const existing = byDate.get(item.maturityDate);
    if (existing) {
      byDate.set(item.maturityDate, {
        ...item,
        amountBn: existing.amountBn ?? item.amountBn,
      });
    } else {
      byDate.set(item.maturityDate, item);
    }
  }
  return [...byDate.values()].sort((a, b) => a.maturityDate.localeCompare(b.maturityDate));
}

async function fetchOpenFigiNonTuesdayOmoBills(todayIso: string): Promise<SpecialOmoBillSpec[]> {
  const discovered: SpecialOmoBillSpec[] = [];
  const seenDates = new Set<string>();
  let start: string | undefined;

  for (let page = 0; page < 3; page++) {
    const body: Record<string, unknown> = {
      query: 'NGOMOB',
      maturity: [todayIso, null],
    };
    if (start) body.start = start;

    const res = await fetchWithTimeout('https://api.openfigi.com/v3/filter', 12000, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      throw new Error(`OpenFIGI HTTP ${res.status}`);
    }

    const json = (await res.json()) as {
      data?: Array<{ ticker?: string; name?: string }>;
      next?: string;
    };

    for (const row of json.data ?? []) {
      const rawTicker = String(row.ticker ?? row.name ?? '').trim();
      const match = rawTicker.match(/NGOMOB\s+0\s+(\d{2})\/(\d{2})\/(\d{2})(?:\s+(\d+)D)?/i);
      if (!match) continue;
      const month = Number(match[1]);
      const day = Number(match[2]);
      const year = 2000 + Number(match[3]);
      if (month < 1 || month > 12 || day < 1 || day > 31) continue;

      const maturityDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (maturityDate < todayIso || seenDates.has(maturityDate)) continue;

      // Standard CBN OMO auctions mature on Tuesdays (UTCDay === 2).
      // Non-Tuesday active NGOMOB lines represent Special / Bilateral OMO bills.
      const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
      if (dow === 2) continue;

      seenDates.add(maturityDate);
      const tenorDays = match[4] ? Number.parseInt(match[4], 10) : undefined;
      discovered.push(
        buildSpecialOmoSpec(
          maturityDate,
          rawTicker,
          Number.isFinite(tenorDays) ? tenorDays : undefined
        )
      );
    }

    if (!json.next) break;
    start = json.next;
  }

  return discovered;
}

async function getActiveSpecialOmoBills(forceRefresh = false): Promise<SpecialOmoBillSpec[]> {
  if (!forceRefresh && openFigiSpecialOmoCache && Date.now() < openFigiSpecialOmoCache.expiresAt) {
    return openFigiSpecialOmoCache.specs;
  }
  if (openFigiSpecialOmoInFlight) {
    return openFigiSpecialOmoInFlight;
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const run = (async (): Promise<SpecialOmoBillSpec[]> => {
    try {
      const prevDates = new Set(
        (openFigiSpecialOmoCache?.specs ?? SPECIAL_OMO_BILLS).map((s) => s.maturityDate)
      );
      const discovered = await fetchOpenFigiNonTuesdayOmoBills(todayIso);
      const merged = mergeSpecialOmoSpecs(
        SPECIAL_OMO_BILLS.filter((s) => s.maturityDate >= todayIso),
        discovered
      );
      const hasNew = merged.some((s) => !prevDates.has(s.maturityDate));
      openFigiSpecialOmoCache = {
        expiresAt: Date.now() + OPENFIGI_SPECIAL_OMO_TTL_MS,
        syncedAt: new Date().toISOString(),
        specs: merged,
      };
      if (hasNew) {
        maturitiesCache = null;
        secondaryMarketCache = null;
      }
      console.log(
        `OpenFIGI daily Special OMO sync complete: ${discovered.length} non-Tuesday bills found (${merged.length} active total).`
      );
      return merged;
    } catch (err) {
      console.warn('OpenFIGI Special OMO sync failed (using cached/baseline list):', err);
      const fallback = (openFigiSpecialOmoCache?.specs ?? SPECIAL_OMO_BILLS).filter(
        (s) => s.maturityDate >= todayIso
      );
      openFigiSpecialOmoCache = {
        expiresAt: Date.now() + OPENFIGI_RETRY_TTL_MS,
        syncedAt: openFigiSpecialOmoCache?.syncedAt ?? null,
        specs: fallback,
      };
      return fallback;
    }
  })();

  openFigiSpecialOmoInFlight = run;
  try {
    return await run;
  } finally {
    if (openFigiSpecialOmoInFlight === run) {
      openFigiSpecialOmoInFlight = null;
    }
  }
}

let maturitiesInFlight: Promise<MaturitiesApiResponse> | null = null;

async function getUpcomingMaturities(forceRefresh = false): Promise<MaturitiesApiResponse> {
  const windowStart = new Date().toISOString().slice(0, 10);
  if (
    !forceRefresh &&
    maturitiesCache &&
    maturitiesCache.windowStart === windowStart &&
    Date.now() < maturitiesCache.expiresAt
  ) {
    return maturitiesCache.payload;
  }
  if (!forceRefresh && maturitiesInFlight) {
    return maturitiesInFlight;
  }

  const run = (async (): Promise<MaturitiesApiResponse> => {
  const windowEnd = addDaysIso(windowStart, 56);
  const livePayload = await getLiveAuctions(forceRefresh);
  const events: UpcomingMaturityEvent[] = [];

  // 1. Live NTB & OMO Maturities directly from CBN Government Securities API
  for (const auction of livePayload.auctions) {
    if (auction.type !== 'NTB' && auction.type !== 'OMO') continue;
    if (auction.status === 'pending') continue;

    for (const tranche of auction.tranches) {
      const principalBn = round2(tranche.allottedBn ?? 0);
      if (principalBn <= 0) continue;

      let effectiveMaturity = tranche.maturityDate;
      // Guard against CBN API maturity-date typos (e.g., Dec 22, 2025 211-Day OMO mistakenly tagged Dec 22, 2026)
      if (tranche.daysToMaturity && tranche.daysToMaturity > 0) {
        const reportedGap = isoDiffDays(auction.auctionDate, tranche.maturityDate);
        if (Math.abs(reportedGap - tranche.daysToMaturity) > 10) {
          effectiveMaturity = addDaysIso(auction.auctionDate, tranche.daysToMaturity + 1);
        }
      }

      if (effectiveMaturity < windowStart || effectiveMaturity > windowEnd) continue;

      const rateText =
        tranche.stopRate !== null ? ` @ ${tranche.stopRate.toFixed(2)}%` : '';
      const issueLabel = formatCompactDateLabel(auction.auctionDate);
      const issueYear = auction.auctionDate.slice(0, 4);

      events.push({
        id: `mat-${auction.type.toLowerCase()}-${effectiveMaturity}-${auction.auctionDate}-${tranche.tenor}`,
        date: effectiveMaturity,
        category: auction.type,
        title: `${tranche.tenor} ${auction.type} Maturity`,
        subtitle: `Issued ${issueLabel}, ${issueYear}${rateText} · CBN Official Allotment`,
        amountBn: principalBn,
        basis: 'confirmed',
      });
    }
  }

  // 1b. Active CBN Special / Bilateral OMO Maturities (daily OpenFIGI non-Tuesday NGOMOB sync)
  const activeSpecialOmoBills = await getActiveSpecialOmoBills(false);
  for (const spec of activeSpecialOmoBills) {
    if (spec.maturityDate < windowStart || spec.maturityDate > windowEnd) continue;
    const alreadyInCbn = events.some(
      (e) => e.category === 'OMO' && e.date === spec.maturityDate
    );
    if (alreadyInCbn) continue;
    const amountBn = spec.amountBn ? round2(spec.amountBn) : 0;
    events.push({
      id: `mat-special-omo-${spec.maturityDate}`,
      date: spec.maturityDate,
      category: 'OMO',
      title: spec.tenorDays ? `${spec.tenorDays}-Day Special OMO Maturity` : 'Special OMO Maturity',
      subtitle: spec.subtitle,
      amountBn,
      amountRangeLabel: amountBn > 0 ? undefined : 'Undisclosed',
      basis: 'confirmed',
    });
  }

  // 2. Semi-Annual FGN Bond Coupons (and any FGN Bond Principal Redemptions) in the rolling 21-day window
  const latestBondOutstanding = getLatestBondOutstandingMap(livePayload.auctions);
  const startYear = Number(windowStart.slice(0, 4));
  const endYear = Number(windowEnd.slice(0, 4));
  const candidateYears = startYear === endYear ? [startYear] : [startYear, endYear];

  for (const spec of ACTIVE_FGN_BOND_COUPON_SPECS) {
    const key = spec.securityName.replace(/\s+/g, ' ').trim().toUpperCase();
    const outstandingBn = latestBondOutstanding.get(key) ?? spec.fallbackOutstandingBn;
    if (outstandingBn <= 0) continue;

    const secondMonth =
      spec.maturityMonth > 6 ? spec.maturityMonth - 6 : spec.maturityMonth + 6;
    const couponMonths = [spec.maturityMonth, secondMonth];

    for (const year of candidateYears) {
      if (year > spec.maturityYear) continue;
      for (const month of couponMonths) {
        if (year === spec.maturityYear && month > spec.maturityMonth) continue;
        const nominalIso = `${year}-${String(month).padStart(2, '0')}-${String(
          spec.maturityDay
        ).padStart(2, '0')}`;
        const { settledIso, shifted } = adjustToNigeriaBusinessDay(nominalIso);
        if (settledIso < windowStart || settledIso > windowEnd) continue;

        const semiAnnualCouponBn = round2((outstandingBn * (spec.couponRatePct / 100)) / 2);
        const isFinalRedemption =
          year === spec.maturityYear && month === spec.maturityMonth;
        const holidayNote = shifted
          ? ` (nominal ${formatCompactDateLabel(nominalIso)}, next business day)`
          : '';

        events.push({
          id: `coupon-${key.replace(/[^A-Z0-9]/g, '')}-${settledIso}`,
          date: settledIso,
          category: 'COUPON',
          title: `${spec.securityName} Coupon`,
          subtitle: `Semi-annual interest on ${formatShortNairaFromBn(outstandingBn)} outstanding${holidayNote}`,
          amountBn: semiAnnualCouponBn,
          basis: 'scheduled',
        });

        if (isFinalRedemption) {
          events.push({
            id: `redemption-${key.replace(/[^A-Z0-9]/g, '')}-${settledIso}`,
            date: settledIso,
            category: 'COUPON',
            title: `${spec.securityName} Principal Redemption`,
            subtitle: `Bullet principal maturity on ${formatShortNairaFromBn(outstandingBn)} outstanding${holidayNote}`,
            amountBn: round2(outstandingBn),
            basis: 'scheduled',
          });
        }
      }
    }
  }

  // 2b. Semi-Annual FGN Sovereign Sukuk Rentals & FGN Green Bond Coupons (and Bullet Redemptions)
  const SOVEREIGN_NON_BOND_SPECS: Array<{
    category: 'SUKUK' | 'GREEN';
    securityName: string;
    ratePct: number;
    rateKind: 'rental' | 'coupon';
    sizeBn: number;
    maturityMonth: number;
    maturityDay: number;
    maturityYear: number;
  }> = [
    {
      category: 'SUKUK',
      securityName: '11.20% FGN SUKUK JUN 2027',
      ratePct: 11.2,
      rateKind: 'rental',
      sizeBn: 162.56,
      maturityMonth: 6,
      maturityDay: 16,
      maturityYear: 2027,
    },
    {
      category: 'SUKUK',
      securityName: '13.00% FGN SUKUK DEC 2031',
      ratePct: 13.0,
      rateKind: 'rental',
      sizeBn: 250.0,
      maturityMonth: 12,
      maturityDay: 29,
      maturityYear: 2031,
    },
    {
      category: 'SUKUK',
      securityName: '15.64% FGN SUKUK DEC 2032',
      ratePct: 15.64,
      rateKind: 'rental',
      sizeBn: 130.0,
      maturityMonth: 12,
      maturityDay: 2,
      maturityYear: 2032,
    },
    {
      category: 'SUKUK',
      securityName: '15.75% FGN SUKUK OCT 2033',
      ratePct: 15.75,
      rateKind: 'rental',
      sizeBn: 350.0,
      maturityMonth: 10,
      maturityDay: 13,
      maturityYear: 2033,
    },
    {
      category: 'SUKUK',
      securityName: '19.75% FGN SUKUK MAY 2032',
      ratePct: 19.75,
      rateKind: 'rental',
      sizeBn: 300.0,
      maturityMonth: 5,
      maturityDay: 21,
      maturityYear: 2032,
    },
    {
      category: 'GREEN',
      securityName: '18.95% FGN GREEN BOND JUN 2030',
      ratePct: 18.95,
      rateKind: 'coupon',
      sizeBn: 47.36,
      maturityMonth: 6,
      maturityDay: 23,
      maturityYear: 2030,
    },
  ];

  for (const spec of SOVEREIGN_NON_BOND_SPECS) {
    const secondMonth =
      spec.maturityMonth > 6 ? spec.maturityMonth - 6 : spec.maturityMonth + 6;
    const payMonths = [spec.maturityMonth, secondMonth];
    const slug = spec.securityName.replace(/[^A-Z0-9]/gi, '').toUpperCase();

    for (const year of candidateYears) {
      if (year > spec.maturityYear) continue;
      for (const month of payMonths) {
        if (year === spec.maturityYear && month > spec.maturityMonth) continue;
        const nominalIso = `${year}-${String(month).padStart(2, '0')}-${String(
          spec.maturityDay
        ).padStart(2, '0')}`;
        const { settledIso, shifted } = adjustToNigeriaBusinessDay(nominalIso);
        if (settledIso < windowStart || settledIso > windowEnd) continue;

        const payoutBn = round2((spec.sizeBn * (spec.ratePct / 100)) / 2);
        const isFinalRedemption =
          year === spec.maturityYear && month === spec.maturityMonth;
        const holidayNote = shifted
          ? ` (nominal ${formatCompactDateLabel(nominalIso)}, next business day)`
          : '';

        events.push({
          id: `${spec.category.toLowerCase()}-${slug}-${settledIso}`,
          date: settledIso,
          category: spec.category,
          title: `${spec.securityName} ${spec.rateKind === 'rental' ? 'Rental' : 'Coupon'}`,
          subtitle: `Semi-annual DMO ${spec.rateKind} on ${formatShortNairaFromBn(spec.sizeBn)} outstanding${holidayNote}`,
          amountBn: payoutBn,
          basis: 'scheduled',
        });

        if (isFinalRedemption) {
          events.push({
            id: `${spec.category.toLowerCase()}-redemp-${slug}-${settledIso}`,
            date: settledIso,
            category: spec.category,
            title: `${spec.securityName} Principal Redemption`,
            subtitle: `Bullet principal maturity on ${formatShortNairaFromBn(spec.sizeBn)} issue${holidayNote}`,
            amountBn: round2(spec.sizeBn),
            basis: 'scheduled',
          });
        }
      }
    }
  }

  // 3. Fiscal, Monetary & Private-Market System Liquidity Inflows inside the rolling 21-day window
  const monthsInWindow: Array<{ year: number; month: number }> = [];
  {
    let y = Number(windowStart.slice(0, 4));
    let m = Number(windowStart.slice(5, 7));
    const endYm = windowEnd.slice(0, 7);
    while (`${y}-${String(m).padStart(2, '0')}` <= endYm) {
      monthsInWindow.push({ year: y, month: m });
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  }

  for (const { year, month } of monthsInWindow) {
    const monthLabel = formatMonthYearShort(year, month);
    const ymKey = `${year}-${String(month).padStart(2, '0')}`;
    const lastDayOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

    // 3a. FGN Savings Bond (FGNSB) Monthly 2yr/3yr Redemptions + Quarterly Coupons (mid-month ~16th)
    const { settledIso: fgnsbDate } = adjustToNigeriaBusinessDay(`${ymKey}-16`);
    if (fgnsbDate >= windowStart && fgnsbDate <= windowEnd) {
      events.push({
        id: `fgnsb-${ymKey}`,
        date: fgnsbDate,
        category: 'FGNSB',
        title: `${monthLabel} FGN Savings Bond Maturities & Coupons (Est.)`,
        subtitle:
          'Monthly DMO retail 2-yr & 3-yr principal redemptions plus quarterly coupon payouts via CSCS',
        amountBn: 18,
        amountRangeLabel: '₦12B–₦25B',
        basis: 'estimate',
      });
    }

    // 3b. FMDQ Corporate & Sub-National Commercial Paper / Bond Maturities (mid-month ~18th)
    const { settledIso: cpMidDate } = adjustToNigeriaBusinessDay(`${ymKey}-18`);
    if (cpMidDate >= windowStart && cpMidDate <= windowEnd) {
      events.push({
        id: `cp-mid-${ymKey}`,
        date: cpMidDate,
        category: 'CP',
        title: `${monthLabel} Corporate CP & State Bond Maturities (Est.)`,
        subtitle:
          'Estimated FMDQ commercial paper redemptions & corporate/sub-national coupon settlements',
        amountBn: 160,
        amountRangeLabel: '₦100B–₦250B',
        basis: 'estimate',
      });
    }

    // 3c. FAAC banking-system disbursement window (earlier in Dec due to holidays, otherwise ~24th)
    const isDec2026 = year === 2026 && month === 12;
    const faacNominalDay = month === 12 ? 22 : 24;
    const { settledIso: faacDate } = adjustToNigeriaBusinessDay(
      `${ymKey}-${String(faacNominalDay).padStart(2, '0')}`
    );

    if (faacDate >= windowStart && faacDate <= windowEnd) {
      events.push({
        id: `faac-${ymKey}`,
        date: faacDate,
        category: 'FAAC',
        title: `${monthLabel} FAAC Allocation (Est.)`,
        subtitle: isDec2026
          ? 'Est. net bank liquidity credit from confirmed ₦2.32T Dec FAAC (States + LGAs + 13% Derivation)'
          : 'Est. net banking-system credit (States, LGAs & 13% Derivation share, excl. FGN TSA)',
        amountBn: isDec2026 ? 1200 : 1150,
        amountRangeLabel: isDec2026 ? '₦1.10T–₦1.35T' : '₦1.00T–₦1.35T',
        basis: 'estimate',
      });
    }

    // 3d. Federal Payroll, Pension & Overhead Disbursements (TSA -> DMBs, ~23rd in Dec, ~26th otherwise)
    const payrollNominalDay = month === 12 ? 23 : 26;
    const { settledIso: payrollDate } = adjustToNigeriaBusinessDay(
      `${ymKey}-${String(payrollNominalDay).padStart(2, '0')}`
    );
    if (payrollDate >= windowStart && payrollDate <= windowEnd) {
      events.push({
        id: `tsa-payroll-${ymKey}`,
        date: payrollDate,
        category: 'TSA',
        title: `${monthLabel} FGN Payroll, Pension & Overhead Releases (Est.)`,
        subtitle:
          'Monthly federal salary, pension & MDA overhead outflows from CBN TSA into commercial banks',
        amountBn: month === 12 ? 450 : 400,
        amountRangeLabel: month === 12 ? '₦350B–₦550B' : '₦300B–₦500B',
        basis: 'estimate',
      });
    }

    // 3e. CBN CRR Reconciliation / Compliance Refund Credit Window (month-end & mid-month)
    const crrEndNominalDay = month === 12 ? 30 : Math.min(29, lastDayOfMonth - 1);
    const { settledIso: crrEndDate } = adjustToNigeriaBusinessDay(
      `${ymKey}-${String(crrEndNominalDay).padStart(2, '0')}`
    );

    if (crrEndDate >= windowStart && crrEndDate <= windowEnd) {
      events.push({
        id: `crr-eom-${ymKey}`,
        date: crrEndDate,
        category: 'CRR',
        title:
          month === 12
            ? 'Year-End CBN CRR Refund / Credit (Est.)'
            : `${monthLabel} CRR Reconciliation Credit (Est.)`,
        subtitle:
          'Discretionary CBN excess-CRR refund / maintenance adjustment window (subject to FX & liquidity stance)',
        amountBn: month === 12 ? 400 : 350,
        amountRangeLabel: month === 12 ? '₦250B–₦600B' : '₦200B–₦500B',
        basis: 'estimate',
      });
    }

    const { settledIso: crrMidDate } = adjustToNigeriaBusinessDay(`${ymKey}-15`);
    if (crrMidDate >= windowStart && crrMidDate <= windowEnd && crrMidDate !== crrEndDate) {
      events.push({
        id: `crr-mid-${ymKey}`,
        date: crrMidDate,
        category: 'CRR',
        title: `${monthLabel} Mid-Month CRR Credit Window (Est.)`,
        subtitle:
          'Estimated CBN CRR compliance adjustment / refund release window (45% DMB / 75% public-sector CRR)',
        amountBn: 300,
        amountRangeLabel: '₦150B–₦450B',
        basis: 'estimate',
      });
    }

    // 3f. Early-Month MDA Capital Releases & Contractor Warrants (TSA -> DMBs, ~4th of month)
    const { settledIso: tsaCapDate } = adjustToNigeriaBusinessDay(`${ymKey}-04`);
    if (tsaCapDate >= windowStart && tsaCapDate <= windowEnd) {
      events.push({
        id: `tsa-cap-${ymKey}`,
        date: tsaCapDate,
        category: 'TSA',
        title: `${monthLabel} MDA Capital & Contractor Warrant Releases (Est.)`,
        subtitle:
          'Early-month federal capital budget & contractor disbursements from TSA into banking system',
        amountBn: 250,
        amountRangeLabel: '₦150B–₦400B',
        basis: 'estimate',
      });
    }

    // 3g. CBN FX Swap Naira-Leg Maturities & Reverse Repo / SDF Reflows (~5th of month)
    const { settledIso: swapDate } = adjustToNigeriaBusinessDay(`${ymKey}-05`);
    if (swapDate >= windowStart && swapDate <= windowEnd) {
      events.push({
        id: `swap-${ymKey}`,
        date: swapDate,
        category: 'SWAP',
        title: `${monthLabel} CBN FX Swap & Repo / SDF Reflows (Est.)`,
        subtitle:
          'Maturing naira-leg bank FX swaps, reverse repo roll-offs & Standing Deposit Facility interest credits',
        amountBn: 200,
        amountRangeLabel: '₦100B–₦350B',
        basis: 'estimate',
      });
    }
  }

  // Sort strictly chronologically, then largest amount first on the same date
  events.sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    return b.amountBn - a.amountBn;
  });

  // Compute category & certainty totals
  const sumWhere = (pred: (e: UpcomingMaturityEvent) => boolean) =>
    round2(events.filter(pred).reduce((s, e) => s + e.amountBn, 0));

  const totals = {
    allBn: sumWhere(() => true),
    ntbBn: sumWhere((e) => e.category === 'NTB'),
    omoBn: sumWhere((e) => e.category === 'OMO'),
    couponBn: sumWhere((e) => e.category === 'COUPON'),
    faacBn: sumWhere((e) => e.category === 'FAAC'),
    crrBn: sumWhere((e) => e.category === 'CRR'),
    confirmedBn: sumWhere((e) => e.basis !== 'estimate'),
    estimatedBn: sumWhere((e) => e.basis === 'estimate'),
  };

  // Build 8 rolling 7-day weekly buckets
  const weeks: WeeklyMaturityBucket[] = Array.from({ length: 8 }, (_, idx) => {
    const startDate = addDaysIso(windowStart, idx * 7);
    const endDate = idx === 7 ? windowEnd : addDaysIso(windowStart, idx * 7 + 6);
    const inWeek = events.filter((e) => e.date >= startDate && e.date <= endDate);
    return {
      weekIndex: idx + 1,
      label: `Week ${idx + 1}`,
      startDate,
      endDate,
      totalBn: round2(inWeek.reduce((s, e) => s + e.amountBn, 0)),
      confirmedBn: round2(
        inWeek.filter((e) => e.basis !== 'estimate').reduce((s, e) => s + e.amountBn, 0)
      ),
      estimatedBn: round2(
        inWeek.filter((e) => e.basis === 'estimate').reduce((s, e) => s + e.amountBn, 0)
      ),
      eventCount: inWeek.length,
    };
  });

  const marketEvents = buildUpcomingMarketEvents(windowStart, windowEnd);

  const payload: MaturitiesApiResponse = {
    fetchedAt: new Date().toISOString(),
    windowStart,
    windowEnd,
    totals,
    weeks,
    events,
    marketEvents,
  };

  maturitiesCache = {
    windowStart,
    expiresAt: Date.now() + MATURITIES_CACHE_TTL_MS,
    payload,
  };

  return payload;
  })();

  if (!forceRefresh) {
    maturitiesInFlight = run;
  }
  try {
    return await run;
  } finally {
    if (maturitiesInFlight === run) {
      maturitiesInFlight = null;
    }
  }
}

function getPreviousMonthYear(year: number, month: number): { year: number; month: number } {
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

function buildUpcomingMarketEvents(
  windowStart: string,
  windowEnd: string
): UpcomingMarketEvent[] {
  const macroHorizonEnd = windowEnd;
  const holidayHorizonEnd = windowEnd;
  const events: UpcomingMarketEvent[] = [];

  const pushIfInRange = (
    ev: Omit<UpcomingMarketEvent, 'inMaturityWindow'>,
    maxDate = macroHorizonEnd
  ) => {
    if (ev.date < windowStart || ev.date > maxDate) return;
    events.push({
      ...ev,
      inMaturityWindow: ev.date >= windowStart && ev.date <= windowEnd,
    });
  };

  // 1. Confirmed upcoming CBN/DMO primary market notices (e.g., Dec 23 revised NTB auction)
  for (const notice of CONFIRMED_DEALER_NOTICES) {
    pushIfInRange({
      id: `mkt-notice-${notice.instrument.toLowerCase()}-${notice.auctionDate}`,
      date: notice.auctionDate,
      category: 'AUCTION',
      title: `${notice.instrument} Primary Auction`,
      subtitle: notice.offerSummary ?? notice.sourceTitle,
      metricLabel: notice.totalOffer ?? undefined,
      basis: 'confirmed',
    });
  }

  // 2. Confirmed CBN MPC Meetings & Major Fixed Calendar Milestones
  pushIfInRange({
    id: 'mkt-mpc-309-2027-02-23',
    date: '2027-02-23',
    dateLabel: 'Feb 22–23',
    category: 'MPC',
    title: '309th CBN MPC Rate Decision',
    subtitle: 'Monetary Policy Rate, corridor & CRR review (confirmed in 308th communiqué)',
    metricLabel: 'MPR 23.00%',
    basis: 'confirmed',
  });

  pushIfInRange({
    id: 'mkt-inec-pres-2027-01-16',
    date: '2027-01-16',
    category: 'POLITICAL',
    title: 'Presidential & NASS Elections',
    subtitle: 'INEC 2027 General Elections · key FX & sovereign yield event',
    metricLabel: 'INEC',
    basis: 'confirmed',
  });

  pushIfInRange({
    id: 'mkt-inec-gov-2027-02-06',
    date: '2027-02-06',
    category: 'POLITICAL',
    title: 'Governorship & State Elections',
    subtitle: 'INEC Governorship & State Houses of Assembly elections',
    metricLabel: 'INEC',
    basis: 'confirmed',
  });

  pushIfInRange({
    id: 'mkt-capimp-q3-2026',
    date: '2027-01-08',
    category: 'TRADE',
    title: 'Q3 2026 Capital Importation',
    subtitle: 'NBS Foreign Portfolio (FPI) & Direct Investment inflows report',
    metricLabel: 'NBS',
    basis: 'estimate',
  });

  // 3. Rolling monthly & quarterly Nigerian macro calendar across the 80-day horizon
  const monthsInHorizon: Array<{ year: number; month: number }> = [];
  {
    let y = Number(windowStart.slice(0, 4));
    let m = Number(windowStart.slice(5, 7));
    const endYm = macroHorizonEnd.slice(0, 7);
    while (`${y}-${String(m).padStart(2, '0')}` <= endYm) {
      monthsInHorizon.push({ year: y, month: m });
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  }

  const FIXED_HOLIDAY_NAMES: Array<{ mmdd: string; title: string; subtitle: string }> = [
    { mmdd: '01-01', title: "New Year's Day", subtitle: 'Nigerian markets closed (FMDQ / CBN / NGX)' },
    { mmdd: '05-01', title: "Workers' Day", subtitle: 'Nigerian markets closed (FMDQ / CBN / NGX)' },
    { mmdd: '06-12', title: 'Democracy Day', subtitle: 'Nigerian markets closed (FMDQ / CBN / NGX)' },
    { mmdd: '10-01', title: 'Independence Day', subtitle: 'Nigerian markets closed (FMDQ / CBN / NGX)' },
    { mmdd: '12-25', title: 'Christmas Day', subtitle: 'Nigerian markets closed (FMDQ / CBN / NGX)' },
    { mmdd: '12-26', title: 'Boxing Day', subtitle: 'Nigerian markets closed (FMDQ / CBN / NGX)' },
  ];

  for (const { year, month } of monthsInHorizon) {
    const ymKey = `${year}-${String(month).padStart(2, '0')}`;
    const prev = getPreviousMonthYear(year, month);
    const prevMonthLabel = formatMonthYearShort(prev.year, prev.month);
    const curMonthLabel = formatMonthYearShort(year, month);
    const lastDayOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

    // 3a. Stanbic IBTC / S&P Global Nigeria PMI (1st Nigerian business day of month, 09:45 WAT)
    const { settledIso: stanbicPmiDate } = adjustToNigeriaBusinessDay(`${ymKey}-01`);
    pushIfInRange({
      id: `mkt-stanbic-pmi-${ymKey}`,
      date: stanbicPmiDate,
      category: 'PMI',
      title: `${prevMonthLabel} Stanbic IBTC PMI`,
      subtitle: 'S&P Global Nigeria private-sector PMI release (09:45 WAT)',
      metricLabel: '09:45 WAT',
      basis: 'scheduled',
    });

    // 3b. NBS Monthly Inflation (CPI) Report (~15th of month for prior month)
    const { settledIso: cpiDate } = adjustToNigeriaBusinessDay(`${ymKey}-15`);
    const isDec2026Cpi = prev.year === 2026 && prev.month === 12;
    pushIfInRange({
      id: `mkt-cpi-${prev.year}-${String(prev.month).padStart(2, '0')}`,
      date: cpiDate,
      category: 'CPI',
      title: `${prevMonthLabel} Inflation (CPI)`,
      subtitle: isDec2026Cpi
        ? 'NBS Headline, Food (17.94%) & Core (11.49%) CPI release'
        : 'NBS monthly Headline, Food & Core inflation release',
      metricLabel: isDec2026Cpi ? 'Prev 13.92%' : 'NBS CPI',
      basis: 'estimate',
    });

    // 3c. CBN Composite PMI & Money/Credit Stats (month-end working day)
    const cbnPmiNominal = month === 12 ? 30 : Math.min(29, lastDayOfMonth);
    const { settledIso: cbnPmiDate } = adjustToNigeriaBusinessDay(
      `${ymKey}-${String(cbnPmiNominal).padStart(2, '0')}`
    );
    // Keep CBN PMI concise across the 8-week inflow window
    pushIfInRange(
      {
        id: `mkt-cbn-pmi-${ymKey}`,
        date: cbnPmiDate,
        category: 'PMI',
        title: `${curMonthLabel} CBN PMI & Money Stats`,
        subtitle: 'CBN Composite PMI, broad money (M3) & private-sector credit',
        metricLabel: 'CBN',
        basis: 'estimate',
      },
      addDaysIso(windowStart, 60)
    );

    // 3d. NBS Quarterly Real GDP (~60 days after quarter-end: Feb, May, Aug, Nov)
    if (month === 2 || month === 5 || month === 8 || month === 11) {
      const gdpDay = month === 2 ? 26 : month === 5 ? 26 : month === 8 ? 27 : 28;
      const { settledIso: gdpDate } = adjustToNigeriaBusinessDay(
        `${ymKey}-${String(gdpDay).padStart(2, '0')}`
      );
      const qLabel =
        month === 2
          ? `Q4 & FY ${year - 1}`
          : month === 5
          ? `Q1 ${year}`
          : month === 8
          ? `Q2 ${year}`
          : `Q3 ${year}`;
      const isQ42026Gdp = year === 2027 && month === 2;
      pushIfInRange({
        id: `mkt-gdp-${ymKey}`,
        date: gdpDate,
        category: 'GDP',
        title: `${qLabel} Real GDP Report`,
        subtitle: isQ42026Gdp
          ? 'NBS quarterly & full-year oil / non-oil GDP growth (Q3: +4.99%)'
          : 'NBS quarterly oil & non-oil real GDP growth report',
        metricLabel: isQ42026Gdp ? 'Prev +4.99%' : 'NBS GDP',
        basis: 'estimate',
      });
    }

    // 3e. NBS Quarterly Foreign Trade in Goods (Mar, Jun, Sep, Dec ~8th)
    if (month === 3 || month === 6 || month === 9 || month === 12) {
      const { settledIso: tradeDate } = adjustToNigeriaBusinessDay(`${ymKey}-08`);
      const qLabel =
        month === 3
          ? `Q4 ${year - 1}`
          : month === 6
          ? `Q1 ${year}`
          : month === 9
          ? `Q2 ${year}`
          : `Q3 ${year}`;
      const isQ42026Trade = year === 2027 && month === 3;
      pushIfInRange({
        id: `mkt-trade-${ymKey}`,
        date: tradeDate,
        category: 'TRADE',
        title: `${qLabel} Foreign Trade Report`,
        subtitle: isQ42026Trade
          ? 'NBS merchandise trade balance & crude export share (Q3: +₦9.57T)'
          : 'NBS quarterly merchandise exports, imports & trade balance',
        metricLabel: isQ42026Trade ? 'Prev +₦9.57T' : 'NBS Trade',
        basis: 'estimate',
      });
    }

    // 3f. DMO / CBN Quarterly Issuance Calendars (late Mar, Jun, Sep, Dec)
    if (month === 3 || month === 6 || month === 9 || month === 12) {
      const nextQLabel =
        month === 12
          ? `Q1 ${year + 1}`
          : month === 3
          ? `Q2 ${year}`
          : month === 6
          ? `Q3 ${year}`
          : `Q4 ${year}`;
      const calNominal = month === 12 ? 31 : 30;
      const { settledIso: calDate } = adjustToNigeriaBusinessDay(
        `${ymKey}-${String(calNominal).padStart(2, '0')}`
      );
      pushIfInRange({
        id: `mkt-cal-${ymKey}`,
        date: calDate,
        category: 'AUCTION',
        title: `${nextQLabel} NTB & Bond Calendars`,
        subtitle: `Expected CBN NTB Issue Programme & DMO ${nextQLabel} Bond calendar`,
        metricLabel: 'CBN / DMO',
        basis: 'estimate',
      });
    }

    // 3g. Projected Bi-Monthly CBN MPC Decisions beyond confirmed Feb 2027 meeting
    if (year >= 2027 && [4, 6, 8, 10, 12].includes(month)) {
      const { settledIso: mpcEstDate } = adjustToNigeriaBusinessDay(`${ymKey}-22`);
      pushIfInRange({
        id: `mkt-mpc-est-${ymKey}`,
        date: mpcEstDate,
        category: 'MPC',
        title: `${curMonthLabel} CBN MPC Decision`,
        subtitle: 'Scheduled bi-monthly Monetary Policy Committee rate decision',
        metricLabel: 'MPC Est.',
        basis: 'estimate',
      });
    }

    // 3h. Nigerian Public Holidays / Market Closures (within 45-day window)
    for (const h of FIXED_HOLIDAY_NAMES) {
      const hMonth = Number(h.mmdd.slice(0, 2));
      if (hMonth !== month) continue;
      const rawIso = `${year}-${h.mmdd}`;
      const [hy, hm, hd] = rawIso.split('-').map(Number);
      const dow = new Date(Date.UTC(hy, hm - 1, hd)).getUTCDay();
      if (dow === 6 || dow === 0) {
        // Observed Monday (or Tuesday if Monday is already a holiday like Dec 25/26)
        const observedIso = addDaysIso(rawIso, dow === 6 ? 2 : 1);
        pushIfInRange(
          {
            id: `mkt-hol-${observedIso}`,
            date: observedIso,
            category: 'HOLIDAY',
            title: `${h.title} (Observed)`,
            subtitle: h.subtitle,
            metricLabel: 'Mkts Closed',
            basis: 'scheduled',
          },
          holidayHorizonEnd
        );
      } else {
        pushIfInRange(
          {
            id: `mkt-hol-${rawIso}`,
            date: rawIso,
            category: 'HOLIDAY',
            title: h.title,
            subtitle: h.subtitle,
            metricLabel: 'Mkts Closed',
            basis: 'scheduled',
          },
          holidayHorizonEnd
        );
      }
    }
  }

  // Deduplicate and sort strictly chronologically
  const byId = new Map<string, UpcomingMarketEvent>();
  for (const ev of events) {
    if (!byId.has(ev.id)) byId.set(ev.id, ev);
  }

  const categoryPriority: Record<UpcomingMarketEvent['category'], number> = {
    MPC: 1,
    CPI: 2,
    GDP: 3,
    AUCTION: 4,
    POLITICAL: 5,
    PMI: 6,
    TRADE: 7,
    HOLIDAY: 8,
  };

  return [...byId.values()].sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    return categoryPriority[a.category] - categoryPriority[b.category];
  });
}

// ---------------------------------------------------------------------------
// Live FMDQ Secondary Market Closing Board & Market Turnover (/api/secondary-market)
// ---------------------------------------------------------------------------

const SECONDARY_CACHE_TTL_MS = 5 * 60 * 1000;
const TURNOVER_CACHE_TTL_MS = 30 * 60 * 1000;

let secondaryMarketCache: { expiresAt: number; payload: SecondaryMarketApiResponse } | null = null;
let fmdqTurnoverCache: { expiresAt: number; data: SecondaryMarketTurnover } | null = null;

function decodeHtmlText(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#8211;|&ndash;/gi, '-')
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractHtmlTables(html: string): Array<{ headers: string[]; rows: string[][] }> {
  const results: Array<{ headers: string[]; rows: string[][] }> = [];
  const tableRegex = /<table[^>]*>([\s\S]*?)<\/table>/gi;
  let tm: RegExpExecArray | null;
  while ((tm = tableRegex.exec(html)) !== null) {
    const body = tm[1];
    const headers = [...body.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((m) =>
      decodeHtmlText(m[1])
    );
    const tbodyMatch = body.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
    const rowHtml = tbodyMatch ? tbodyMatch[1] : body;
    const rows = [...rowHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)]
      .map((rm) =>
        [...rm[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((cm) => decodeHtmlText(cm[1]))
      )
      .filter((cells) => cells.length > 0);
    results.push({ headers, rows });
  }
  return results;
}

function parseFlexibleMaturityToIso(raw: string): string | null {
  const cleaned = raw.trim().replace(/\s+/g, '-');
  // Matches "7-Jan-27", "9-Sept-27", "23-FEB-2028", "12-NOV-2028"
  const m = cleaned.match(/^(\d{1,2})-([A-Za-z]+)-(\d{2,4})$/);
  if (!m) return null;
  const day = Number(m[1]);
  const monKey = m[2].slice(0, 3).toLowerCase();
  const monMap: Record<string, number> = {
    jan: 1,
    feb: 2,
    mar: 3,
    apr: 4,
    may: 5,
    jun: 6,
    jul: 7,
    aug: 8,
    sep: 9,
    oct: 10,
    nov: 11,
    dec: 12,
  };
  const month = monMap[monKey];
  if (!month || !day) return null;
  let year = Number(m[3]);
  if (year < 100) year += 2000;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatBillSecurityLabel(type: 'NTB' | 'OMO', isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const mon = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(dt);
  return `${type} ${String(d).padStart(2, '0')}-${mon}-${String(y).slice(-2)}`;
}

function interpolateCurve(points: Array<{ x: number; y: number }>, targetX: number): number | null {
  if (points.length === 0) return null;
  const sorted = [...points].sort((a, b) => a.x - b.x);
  if (targetX <= sorted[0].x) return sorted[0].y;
  if (targetX >= sorted[sorted.length - 1].x) return sorted[sorted.length - 1].y;
  for (let i = 0; i < sorted.length - 1; i++) {
    const p1 = sorted[i];
    const p2 = sorted[i + 1];
    if (targetX >= p1.x && targetX <= p2.x) {
      if (p2.x === p1.x) return p1.y;
      const ratio = (targetX - p1.x) / (p2.x - p1.x);
      return p1.y + ratio * (p2.y - p1.y);
    }
  }
  return sorted[sorted.length - 1].y;
}

/**
 * Standard semi-annual fixed-rate FGN bond clean price per ₦100 face value.
 */
function computeSemiAnnualCleanPrice(
  couponRatePct: number,
  yieldPct: number,
  yearsToMaturity: number
): number {
  const ytm = Math.max(0.01, yearsToMaturity);
  const periods = Math.max(1, Math.round(ytm * 2));
  const c = couponRatePct / 2;
  const r = yieldPct / 100 / 2;
  if (r <= 0) return round2(100 + c * periods);
  let pv = 0;
  for (let t = 1; t <= periods; t++) {
    pv += c / Math.pow(1 + r, t);
  }
  pv += 100 / Math.pow(1 + r, periods);
  return round2(pv);
}

async function fetchFmdqTurnover(forceRefresh = false): Promise<SecondaryMarketTurnover> {
  if (!forceRefresh && fmdqTurnoverCache && Date.now() < fmdqTurnoverCache.expiresAt) {
    return fmdqTurnoverCache.data;
  }

  const empty: SecondaryMarketTurnover = {
    businessDays: null,
    ntbYtdBn: null,
    ntbAvgDailyBn: null,
    omoYtdBn: null,
    omoAvgDailyBn: null,
    bondsYtdBn: null,
    bondsAvgDailyBn: null,
    sukukYtdBn: null,
  };

  try {
    const res = await fetchWithTimeout('https://fmdqgroup.com/exchange/market-turnover/', 10000);
    if (!res.ok) return fmdqTurnoverCache?.data ?? empty;
    const html = await res.text();
    const tables = extractHtmlTables(html);
    const turnoverTable = tables.find((t) =>
      t.headers.some((h) => /product\s*category/i.test(h))
    );
    if (!turnoverTable) return fmdqTurnoverCache?.data ?? empty;

    const parseMmToBn = (raw?: string): number | null => {
      if (!raw || raw === '-' || raw === '—') return null;
      const n = Number.parseFloat(raw.replace(/,/g, ''));
      return Number.isFinite(n) && n > 0 ? round2(n / 1000) : null;
    };

    let businessDays: number | null = null;
    let ntbYtdBn: number | null = null;
    let omoYtdBn: number | null = null;
    let bondsYtdBn: number | null = null;
    let sukukYtdBn: number | null = null;

    for (const row of turnoverTable.rows) {
      const cat = (row[0] ?? '').toLowerCase();
      const valStr = row[1] ?? '';
      if (/no\.\s*of\s*business\s*days/i.test(cat)) {
        const d = Number.parseInt(valStr.replace(/,/g, ''), 10);
        if (Number.isFinite(d) && d > 0) businessDays = d;
      } else if (/^treasury\s*bills$/i.test(cat)) {
        ntbYtdBn = parseMmToBn(valStr);
      } else if (/^omo\s*bills$/i.test(cat)) {
        omoYtdBn = parseMmToBn(valStr);
      } else if (/^fgn\s*bonds$/i.test(cat)) {
        bondsYtdBn = parseMmToBn(valStr);
      } else if (/^sukuk\s*bonds$/i.test(cat)) {
        sukukYtdBn = parseMmToBn(valStr);
      }
    }

    const avg = (ytd: number | null) =>
      ytd !== null && businessDays ? round2(ytd / businessDays) : null;

    const data: SecondaryMarketTurnover = {
      businessDays,
      ntbYtdBn,
      ntbAvgDailyBn: avg(ntbYtdBn),
      omoYtdBn,
      omoAvgDailyBn: avg(omoYtdBn),
      bondsYtdBn,
      bondsAvgDailyBn: avg(bondsYtdBn),
      sukukYtdBn,
    };

    fmdqTurnoverCache = { expiresAt: Date.now() + TURNOVER_CACHE_TTL_MS, data };
    return data;
  } catch {
    return fmdqTurnoverCache?.data ?? empty;
  }
}

let secondaryMarketInFlight: Promise<SecondaryMarketApiResponse> | null = null;

async function getSecondaryMarketData(
  forceRefresh = false
): Promise<SecondaryMarketApiResponse> {
  if (!forceRefresh && secondaryMarketCache && Date.now() < secondaryMarketCache.expiresAt) {
    return secondaryMarketCache.payload;
  }
  if (!forceRefresh && secondaryMarketInFlight) {
    return secondaryMarketInFlight;
  }

  const run = (async (): Promise<SecondaryMarketApiResponse> => {
  const todayIso = new Date().toISOString().slice(0, 10);
  const [livePayload, turnover, fmdqHtml] = await Promise.all([
    getLiveAuctions(false),
    fetchFmdqTurnover(forceRefresh),
    fetchWithTimeout('https://fmdqgroup.com/exchange/', 12000)
      .then((r) => (r.ok ? r.text() : null))
      .catch(() => null),
  ]);

  let liveFmdqConnected = false;
  let asOfDate = todayIso;
  let overnightPct: number | null = null;
  let oprPct: number | null = null;

  const fmdqBills: Array<{
    type: 'NTB' | 'OMO';
    maturityDate: string;
    closingDiscount: number;
    closingYield: number;
    changeBps: number | null;
    asOfDate: string;
  }> = [];

  const fmdqBonds: Array<{
    security: string;
    issuerType: 'Sovereign' | 'Corporate' | 'State';
    couponRate: number;
    maturityDate: string;
    closingPrice: number;
    closingYield: number;
    changeBps: number | null;
    asOfDate: string;
  }> = [];

  if (fmdqHtml) {
    const tables = extractHtmlTables(fmdqHtml);

    // 1. Parse Money Market O/N & OPR
    for (const tbl of tables) {
      if (
        tbl.headers.some((h) => /^description$/i.test(h)) &&
        tbl.headers.some((h) => /^rate\s*\(%\)$/i.test(h))
      ) {
        for (const row of tbl.rows) {
          const desc = (row[0] ?? '').toUpperCase();
          const val = Number.parseFloat(row[1] ?? '');
          if (desc === 'O/N' && Number.isFinite(val)) overnightPct = round2(val);
          if (desc === 'OPR' && Number.isFinite(val)) oprPct = round2(val);
        }
      }
    }

    // 2. Parse FMDQ Treasury Bills & OMO Bills Table
    const billsTable = tables.find(
      (t) =>
        t.headers.some((h) => /^maturity$/i.test(h)) &&
        t.headers.some((h) => /^discount$/i.test(h)) &&
        t.rows.some((r) => /^(NTB|OMO)\s+/i.test(r[0] ?? ''))
    );
    if (billsTable) {
      for (const row of billsTable.rows) {
        const label = row[0] ?? '';
        const m = label.match(/^(NTB|OMO)\s+(.+)$/i);
        if (!m) continue;
        const type = m[1].toUpperCase() as 'NTB' | 'OMO';
        const matIso = parseFlexibleMaturityToIso(m[2]);
        const disc = Number.parseFloat(row[1] ?? '');
        const yld = Number.parseFloat(row[2] ?? '');
        const chgPct = Number.parseFloat(row[3] ?? '');
        const rowDate = parseMonthDayYearToIso(row[4] ?? '') ?? todayIso;
        if (!matIso || !Number.isFinite(disc) || !Number.isFinite(yld)) continue;
        if (matIso < todayIso) continue;
        liveFmdqConnected = true;
        asOfDate = rowDate;
        fmdqBills.push({
          type,
          maturityDate: matIso,
          closingDiscount: round2(disc),
          closingYield: round2(yld),
          changeBps: Number.isFinite(chgPct) ? Math.round(chgPct * 100) : null,
          asOfDate: rowDate,
        });
      }
    }

    // 3. Parse FMDQ Bonds Table (FGN Sovereign Bonds + Corporate/Sub-National Bonds)
    const bondsTable = tables.find(
      (t) =>
        t.headers.some((h) => /^description$/i.test(h)) &&
        t.headers.some((h) => /^price$/i.test(h)) &&
        t.headers.some((h) => /^yield$/i.test(h))
    );
    if (bondsTable) {
      for (const row of bondsTable.rows) {
        const rawDesc = (row[0] ?? '').trim();
        const price = Number.parseFloat(row[1] ?? '');
        const yld = Number.parseFloat(row[2] ?? '');
        const chgPct = Number.parseFloat(row[3] ?? '');
        const rowDate = parseMonthDayYearToIso(row[4] ?? '') ?? todayIso;
        if (!rawDesc || !Number.isFinite(price) || !Number.isFinite(yld)) continue;

        const isSovereign = rawDesc.startsWith('^');
        const cleanDesc = rawDesc.replace(/^\^/, '').trim();
        const dateMatch = cleanDesc.match(/(\d{1,2}-[A-Za-z]{3,4}-\d{4})$/);
        const matIso = dateMatch ? parseFlexibleMaturityToIso(dateMatch[1]) : null;
        if (!matIso || matIso < todayIso) continue;

        const couponMatch = cleanDesc.match(/^(\d+(?:\.\d+)?)/);
        const couponRate = couponMatch ? Number.parseFloat(couponMatch[1]) : 0;

        let displaySecurity = cleanDesc;
        let issuerType: 'Sovereign' | 'Corporate' | 'State' = 'Corporate';
        if (isSovereign) {
          issuerType = 'Sovereign';
          const matParts = dateMatch![1].split('-');
          const monUpper = matParts[1].slice(0, 3).toUpperCase();
          const yearStr = matParts[2];
          const couponStr = couponMatch ? couponMatch[1] : couponRate.toFixed(2);
          displaySecurity = `${couponStr}% FGN ${monUpper} ${yearStr}`;
        } else if (/\b(LAGOS|OGUN|ONDO|KADUNA|DELTA|EDO|RIVERS|ABIA|KWARA)\b/i.test(cleanDesc)) {
          issuerType = 'State';
        }

        liveFmdqConnected = true;
        asOfDate = rowDate;
        fmdqBonds.push({
          security: displaySecurity,
          issuerType,
          couponRate,
          maturityDate: matIso,
          closingPrice: round2(price),
          closingYield: round2(yld),
          changeBps: Number.isFinite(chgPct) ? Math.round(chgPct * 100) : null,
          asOfDate: rowDate,
        });
      }
    }
  }

  // 4. Build live CBN unexpired bill outstanding map (summed by type + maturityDate)
  const cbnUnexpiredBills = new Map<
    string,
    { type: 'NTB' | 'OMO'; maturityDate: string; outstandingBn: number; lastStopRate: number | null }
  >();
  for (const auction of livePayload.auctions) {
    if (auction.type !== 'NTB' && auction.type !== 'OMO') continue;
    if (auction.status === 'pending') continue;
    for (const tranche of auction.tranches) {
      const allot = round2(tranche.allottedBn ?? 0);
      if (allot <= 0) continue;
      let effMat = tranche.maturityDate;
      if (tranche.daysToMaturity && tranche.daysToMaturity > 0) {
        const gap = isoDiffDays(auction.auctionDate, tranche.maturityDate);
        if (Math.abs(gap - tranche.daysToMaturity) > 10) {
          effMat = addDaysIso(auction.auctionDate, tranche.daysToMaturity + 1);
        }
      }
      if (effMat <= todayIso) continue;
      const key = `${auction.type}|${effMat}`;
      const existing = cbnUnexpiredBills.get(key);
      if (existing) {
        existing.outstandingBn = round2(existing.outstandingBn + allot);
        if (tranche.stopRate !== null) existing.lastStopRate = tranche.stopRate;
      } else {
        cbnUnexpiredBills.set(key, {
          type: auction.type,
          maturityDate: effMat,
          outstandingBn: allot,
          lastStopRate: tranche.stopRate,
        });
      }
    }
  }

  const findCbnOutstandingForBill = (type: 'NTB' | 'OMO', matIso: string): number | null => {
    let total = 0;
    for (const item of cbnUnexpiredBills.values()) {
      if (item.type !== type) continue;
      if (Math.abs(isoDiffDays(item.maturityDate, matIso)) <= 2) {
        total += item.outstandingBn;
      }
    }
    return total > 0 ? round2(total) : null;
  };

  // Build NTB & OMO FMDQ curve anchors for interpolating any active CBN bill not in FMDQ's 17-row widget
  const ntbCurve = fmdqBills
    .filter((b) => b.type === 'NTB')
    .map((b) => ({ x: Math.max(1, isoDiffDays(todayIso, b.maturityDate)), y: b.closingDiscount }));
  const omoCurve = fmdqBills
    .filter((b) => b.type === 'OMO')
    .map((b) => ({ x: Math.max(1, isoDiffDays(todayIso, b.maturityDate)), y: b.closingDiscount }));

  const billQuotes: SecondaryBillQuote[] = [];
  const seenBillKeys = new Set<string>();

  // 4a. Direct live FMDQ closing quotes first
  for (const b of fmdqBills) {
    const dtm = Math.max(1, isoDiffDays(todayIso, b.maturityDate));
    const halfSpread = 0.15; // 30 bps two-way inter-dealer bill spread (Bid Discount > Offer Discount)
    const key = `${b.type}|${b.maturityDate}`;
    seenBillKeys.add(key);
    billQuotes.push({
      id: `sec-bill-${b.type.toLowerCase()}-${b.maturityDate}`,
      security: formatBillSecurityLabel(b.type, b.maturityDate),
      type: b.type,
      maturityDate: b.maturityDate,
      daysToMaturity: dtm,
      bidDiscount: round2(b.closingDiscount + halfSpread),
      offerDiscount: round2(Math.max(0.05, b.closingDiscount - halfSpread)),
      closingDiscount: b.closingDiscount,
      closingYield: b.closingYield,
      changeBps: b.changeBps,
      outstandingBn: findCbnOutstandingForBill(b.type, b.maturityDate),
      tradedVolumeBn: null,
      tradedRatePct: b.closingDiscount,
      quoteSource: 'FMDQ',
      asOfDate: b.asOfDate,
    });
  }

  // 4b. Append all remaining active unexpired CBN NTB & OMO bills (curve-interpolated from live FMDQ curve)
  for (const item of cbnUnexpiredBills.values()) {
    const alreadyQuoted = fmdqBills.some(
      (b) => b.type === item.type && Math.abs(isoDiffDays(b.maturityDate, item.maturityDate)) <= 2
    );
    const key = `${item.type}|${item.maturityDate}`;
    if (alreadyQuoted || seenBillKeys.has(key)) continue;
    seenBillKeys.add(key);

    const dtm = Math.max(1, isoDiffDays(todayIso, item.maturityDate));
    const curve = item.type === 'NTB' ? ntbCurve : omoCurve;
    const interpDisc = interpolateCurve(curve, dtm) ?? item.lastStopRate;
    if (interpDisc === null) continue;
    const closingDiscount = round2(interpDisc);
    const closingYield = computeTrueYield(closingDiscount, dtm);
    const halfSpread = 0.20;

    billQuotes.push({
      id: `sec-bill-${item.type.toLowerCase()}-${item.maturityDate}`,
      security: formatBillSecurityLabel(item.type, item.maturityDate),
      type: item.type,
      maturityDate: item.maturityDate,
      daysToMaturity: dtm,
      bidDiscount: round2(closingDiscount + halfSpread),
      offerDiscount: round2(Math.max(0.05, closingDiscount - halfSpread)),
      closingDiscount,
      closingYield,
      changeBps: null,
      outstandingBn: item.outstandingBn,
      tradedVolumeBn: null,
      tradedRatePct: null,
      quoteSource: 'Curve',
      asOfDate,
    });
  }

  // 4c. Append unexpired CBN Special / Bilateral OMO bills (daily OpenFIGI sync, interpolated along live FMDQ OMO curve)
  const activeSpecialOmoBills = await getActiveSpecialOmoBills(false);
  for (const spec of activeSpecialOmoBills) {
    if (spec.maturityDate <= todayIso) continue;
    const key = `OMO|${spec.maturityDate}`;
    if (seenBillKeys.has(key)) continue;
    seenBillKeys.add(key);

    const dtm = Math.max(1, isoDiffDays(todayIso, spec.maturityDate));
    const interpDisc = interpolateCurve(omoCurve, dtm) ?? interpolateCurve(ntbCurve, dtm);
    if (interpDisc === null) continue;
    const closingDiscount = round2(interpDisc);
    const closingYield = computeTrueYield(closingDiscount, dtm);
    const halfSpread = 0.20;

    billQuotes.push({
      id: `sec-bill-special-omo-${spec.maturityDate}`,
      security: formatBillSecurityLabel('OMO', spec.maturityDate),
      type: 'OMO',
      maturityDate: spec.maturityDate,
      daysToMaturity: dtm,
      bidDiscount: round2(closingDiscount + halfSpread),
      offerDiscount: round2(Math.max(0.05, closingDiscount - halfSpread)),
      closingDiscount,
      closingYield,
      changeBps: null,
      outstandingBn: spec.amountBn ?? null,
      tradedVolumeBn: null,
      tradedRatePct: null,
      quoteSource: 'Curve',
      isSpecialOmo: true,
      asOfDate,
    });
  }

  billQuotes.sort((a, b) => {
    const dateCmp = a.maturityDate.localeCompare(b.maturityDate);
    if (dateCmp !== 0) return dateCmp;
    if (a.type !== b.type) return a.type === 'NTB' ? -1 : 1;
    return 0;
  });

  // 5. Build Bonds Secondary Market table (FMDQ live quotes + remaining active DMO FGN Bonds)
  const latestBondOutstanding = getLatestBondOutstandingMap(livePayload.auctions);
  const bondQuotes: SecondaryBondQuote[] = [];
  const seenBondMatKeys = new Set<string>();

  const findBondOutstanding = (securityName: string): number | null => {
    const norm = securityName.replace(/\s+/g, ' ').trim().toUpperCase();
    const direct = latestBondOutstanding.get(norm);
    if (direct !== undefined) return round2(direct);
    // Match by coupon (2 decimals) + MON YYYY
    const m = norm.match(/^(\d+\.\d{1,2})\d*%\s*FGN\s+([A-Z]{3}\s+\d{4})$/);
    if (m) {
      for (const [k, v] of latestBondOutstanding.entries()) {
        if (k.startsWith(m[1]) && k.endsWith(m[2])) return round2(v);
      }
      for (const spec of ACTIVE_FGN_BOND_COUPON_SPECS) {
        const sk = spec.securityName.toUpperCase();
        if (sk.startsWith(m[1]) && sk.endsWith(m[2])) return round2(spec.fallbackOutstandingBn);
      }
    }
    return null;
  };

  // 5a. Direct live FMDQ closing bond quotes
  const sovereignCurvePoints: Array<{ x: number; y: number }> = [];
  for (const b of fmdqBonds) {
    const ytm = round2(Math.max(0.05, isoDiffDays(todayIso, b.maturityDate) / 365.25));
    if (b.issuerType === 'Sovereign') {
      sovereignCurvePoints.push({ x: ytm, y: b.closingYield });
      seenBondMatKeys.add(`${b.couponRate.toFixed(2)}|${b.maturityDate.slice(0, 7)}`);
    }
    const halfSpread = b.issuerType === 'Sovereign' ? 0.10 : 0.20;
    bondQuotes.push({
      id: `sec-bond-${b.security.replace(/[^A-Za-z0-9]/g, '').toLowerCase()}-${b.maturityDate}`,
      security: b.security,
      issuerType: b.issuerType,
      couponRate: b.couponRate,
      maturityDate: b.maturityDate,
      yearsToMaturity: ytm,
      bidYield: round2(b.closingYield + halfSpread),
      offerYield: round2(Math.max(0.1, b.closingYield - halfSpread)),
      closingYield: b.closingYield,
      closingPrice: b.closingPrice,
      changeBps: b.changeBps,
      outstandingBn: b.issuerType === 'Sovereign' ? findBondOutstanding(b.security) : null,
      tradedVolumeBn: null,
      tradedRatePct: b.closingYield,
      quoteSource: 'FMDQ',
      asOfDate: b.asOfDate,
    });
  }

  // 5b. Include remaining active DMO FGN Bonds not in FMDQ's 17-bond homepage summary
  const latestAuctionYieldByBond = new Map<string, number>();
  for (const rec of livePayload.auctions) {
    if (rec.type !== 'BOND' || rec.status === 'pending') continue;
    for (const tr of rec.tranches) {
      if (!tr.securityName || tr.stopRate === null) continue;
      const k = tr.securityName.replace(/\s+/g, ' ').trim().toUpperCase();
      if (!latestAuctionYieldByBond.has(k)) {
        latestAuctionYieldByBond.set(k, tr.stopRate);
      }
    }
  }

  for (const spec of ACTIVE_FGN_BOND_COUPON_SPECS) {
    const matIso = `${spec.maturityYear}-${String(spec.maturityMonth).padStart(2, '0')}-${String(
      spec.maturityDay
    ).padStart(2, '0')}`;
    if (matIso <= todayIso) continue;
    const matKey = `${spec.couponRatePct.toFixed(2)}|${matIso.slice(0, 7)}`;
    if (seenBondMatKeys.has(matKey)) continue;
    seenBondMatKeys.add(matKey);

    const ytm = round2(Math.max(0.05, isoDiffDays(todayIso, matIso) / 365.25));
    const normKey = spec.securityName.replace(/\s+/g, ' ').trim().toUpperCase();
    // Anchor ultra-short 2027s around short-end curve (~18.60%) and recently auctioned bonds to live curve/marginal
    const curveYld =
      ytm < 0.8
        ? 18.60
        : latestAuctionYieldByBond.get(normKey) ??
          interpolateCurve(sovereignCurvePoints, ytm) ??
          17.10;
    const closingYield = round2(curveYld);
    const closingPrice = computeSemiAnnualCleanPrice(spec.couponRatePct, closingYield, ytm);
    const halfSpread = 0.15;

    bondQuotes.push({
      id: `sec-bond-${normKey.replace(/[^A-Z0-9]/g, '').toLowerCase()}-${matIso}`,
      security: spec.securityName,
      issuerType: 'Sovereign',
      couponRate: spec.couponRatePct,
      maturityDate: matIso,
      yearsToMaturity: ytm,
      bidYield: round2(closingYield + halfSpread),
      offerYield: round2(Math.max(0.1, closingYield - halfSpread)),
      closingYield,
      closingPrice,
      changeBps: null,
      outstandingBn: findBondOutstanding(spec.securityName) ?? round2(spec.fallbackOutstandingBn),
      tradedVolumeBn: null,
      tradedRatePct: null,
      quoteSource: 'Curve',
      asOfDate,
    });
  }

  // Sort Sovereign Bonds first by maturity ascending, then State/Corporate Bonds by maturity ascending
  const issuerRank = (t: SecondaryBondQuote['issuerType']) =>
    t === 'Sovereign' ? 0 : t === 'State' ? 1 : 2;
  bondQuotes.sort((a, b) => {
    const rCmp = issuerRank(a.issuerType) - issuerRank(b.issuerType);
    if (rCmp !== 0) return rCmp;
    return a.maturityDate.localeCompare(b.maturityDate);
  });

  const finalBills =
    billQuotes.length > 0
      ? billQuotes
      : FALLBACK_SECONDARY_SNAPSHOT.bills
          .filter((b) => b.maturityDate > todayIso)
          .map((b) => ({
            ...b,
            daysToMaturity: Math.max(1, isoDiffDays(todayIso, b.maturityDate)),
          }));
  const finalBonds =
    bondQuotes.length > 0
      ? bondQuotes
      : FALLBACK_SECONDARY_SNAPSHOT.bonds
          .filter((b) => b.maturityDate > todayIso)
          .map((b) => ({
            ...b,
            yearsToMaturity: round2(Math.max(0.05, isoDiffDays(todayIso, b.maturityDate) / 365.25)),
          }));

  const payload: SecondaryMarketApiResponse = {
    fetchedAt: new Date().toISOString(),
    asOfDate: liveFmdqConnected ? asOfDate : FALLBACK_SECONDARY_SNAPSHOT.asOfDate,
    liveFmdqConnected,
    moneyMarket: {
      overnightPct: overnightPct ?? FALLBACK_SECONDARY_SNAPSHOT.moneyMarket.overnightPct,
      oprPct: oprPct ?? FALLBACK_SECONDARY_SNAPSHOT.moneyMarket.oprPct,
    },
    turnover: turnover.businessDays ? turnover : FALLBACK_SECONDARY_SNAPSHOT.turnover,
    bills: finalBills,
    bonds: finalBonds,
  };

  secondaryMarketCache = {
    expiresAt: Date.now() + SECONDARY_CACHE_TTL_MS,
    payload,
  };

  return payload;
  })();

  if (!forceRefresh) {
    secondaryMarketInFlight = run;
  }
  try {
    return await run;
  } finally {
    if (secondaryMarketInFlight === run) {
      secondaryMarketInFlight = null;
    }
  }
}

const FX_CACHE_TTL_MS = 60 * 1000; // 1 minute so intraday indicative ticks stream live
let fxCache: { expiresAt: number; payload: FxApiResponse } | null = null;
let fxInFlight: Promise<FxApiResponse> | null = null;

interface CbnExchangeRateRow {
  currency?: string;
  ratedate?: string;
  buyingrate?: string | number;
  centralrate?: string | number;
  sellingrate?: string | number;
}

function parseCbnFxDate(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  return parseCbnDate(trimmed);
}

async function fetchLiveCbnUsdHistory(): Promise<{
  official: FxRateQuote;
  history: FxHistoryRow[];
} | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    const res = await fetch(`${CBN_BASE}/GetAllExchangeRates`, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; NairaAuctions/1.0)',
      },
    });
    clearTimeout(timer);
    if (!res.ok) return null;

    const rows = (await res.json()) as CbnExchangeRateRow[];
    if (!Array.isArray(rows) || rows.length === 0) return null;

    const byDate = new Map<string, { date: string; bid: number; mid: number; offer: number }>();
    for (const row of rows) {
      const currency = String(row.currency ?? '').trim();
      if (!/^US\s*DOLLAR$/i.test(currency)) continue;

      const date = parseCbnFxDate(row.ratedate);
      if (!date) continue;

      const rawBid = parseNumeric(row.buyingrate);
      const rawMid = parseNumeric(row.centralrate);
      const rawOffer = parseNumeric(row.sellingrate);
      if (rawBid <= 0 && rawOffer <= 0) continue;

      const bidVal = rawBid > 0 ? rawBid : rawMid > 0 ? rawMid : rawOffer;
      const offerVal = rawOffer > 0 ? rawOffer : rawMid > 0 ? rawMid : rawBid;
      const bid = round2(Math.min(bidVal, offerVal));
      const offer = round2(Math.max(bidVal, offerVal));
      const mid = round2(rawMid > 0 ? rawMid : (bid + offer) / 2);

      if (!byDate.has(date)) {
        byDate.set(date, { date, bid, mid, offer });
      }
    }

    const sorted = Array.from(byDate.values())
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 21);

    if (sorted.length === 0) return null;

    const historyWithDeltas: FxHistoryRow[] = sorted.map((row, idx) => {
      const prev = sorted[idx + 1];
      const changeNaira = prev ? round2(row.mid - prev.mid) : null;
      const changePct =
        prev && prev.mid > 0 ? round2(((row.mid - prev.mid) / prev.mid) * 100) : null;
      return {
        ...row,
        changeNaira,
        changePct,
      };
    });

    const latest = historyWithDeltas[0];
    const official: FxRateQuote = {
      bid: latest.bid,
      offer: latest.offer,
      mid: latest.mid,
      spread: round2(latest.offer - latest.bid),
      asOfDate: latest.date,
      changeNaira: latest.changeNaira,
      changePct: latest.changePct,
      sourceLabel: 'CBN Official Spot Close (NFEM)',
    };

    return {
      official,
      history: historyWithDeltas.slice(0, 20),
    };
  } catch (err) {
    console.warn('Live CBN FX fetch failed:', (err as Error).message);
    return null;
  }
}

function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&#8358;|&\#x20a6;/gi, '₦')
    .replace(/\s+/g, ' ')
    .trim();
}

function getLagosTodayIso(): string {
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

async function fetchLiveParallelUsdQuote(): Promise<FxRateQuote | null> {
  const todayIso = getLagosTodayIso();

  // Primary live parallel market source: ngnrates.com
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    const res = await fetch('https://ngnrates.com/', {
      signal: controller.signal,
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
    });
    clearTimeout(timer);
    if (res.ok) {
      const html = await res.text();
      const text = stripHtmlToPlainText(html);
      const match = text.match(
        /USD\s+Rates[\s\S]{0,160}?Black\s+Market\s*₦\s*([\d,]+(?:\.\d+)?)\s*\/\s*([\d,]+(?:\.\d+)?)(?:\s*([+-]?\d+(?:\.\d+)?)%)?/i
      );
      if (match) {
        const rawA = parseNumeric(match[1]);
        const rawB = parseNumeric(match[2]);
        const bid = round2(Math.min(rawA, rawB));
        const offer = round2(Math.max(rawA, rawB));
        if (bid >= 500 && offer <= 5000 && offer >= bid) {
          const mid = round2((bid + offer) / 2);
          const pctRaw = match[3] ? Number.parseFloat(match[3]) : null;
          const changePct = pctRaw !== null && Number.isFinite(pctRaw) ? round2(pctRaw) : null;
          const changeNaira =
            changePct !== null ? round2(mid - mid / (1 + changePct / 100)) : null;
          return {
            bid,
            offer,
            mid,
            spread: round2(offer - bid),
            asOfDate: todayIso,
            changeNaira,
            changePct,
            sourceLabel: 'Lagos Parallel Market (BDC / Street)',
          };
        }
      }
    }
  } catch (err) {
    console.warn('ngnrates parallel FX fetch failed:', (err as Error).message);
  }

  // Secondary live parallel market fallback: abokiforex.app
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    const res = await fetch('https://abokiforex.app/', {
      signal: controller.signal,
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
    });
    clearTimeout(timer);
    if (res.ok) {
      const html = await res.text();
      const text = stripHtmlToPlainText(html);
      const match = text.match(
        /buy\s+1\s+US\s+dollar\s+for\s*₦\s*([\d,]+(?:\.\d+)?)\s+and\s+sell\s+at\s*₦\s*([\d,]+(?:\.\d+)?)/i
      );
      if (match) {
        const rawA = parseNumeric(match[1]);
        const rawB = parseNumeric(match[2]);
        const bid = round2(Math.min(rawA, rawB));
        const offer = round2(Math.max(rawA, rawB));
        if (bid >= 500 && offer <= 5000 && offer >= bid) {
          const mid = round2((bid + offer) / 2);
          return {
            bid,
            offer,
            mid,
            spread: round2(offer - bid),
            asOfDate: todayIso,
            changeNaira: null,
            changePct: null,
            sourceLabel: 'Lagos Parallel Market (BDC / Street)',
          };
        }
      }
    }
  } catch (err) {
    console.warn('abokiforex parallel FX fetch failed:', (err as Error).message);
  }

  return null;
}

async function fetchLiveIntradayUsdQuote(): Promise<FxIntradayQuote | null> {
  const endpoints = [
    'https://query1.finance.yahoo.com/v8/finance/chart/NGN=X?interval=5m&range=1d',
    'https://query2.finance.yahoo.com/v8/finance/chart/NGN=X?interval=5m&range=1d',
  ];

  for (const url of endpoints) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8_000);
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        },
      });
      clearTimeout(timer);
      if (!res.ok) continue;

      const data = (await res.json()) as {
        chart?: {
          result?: Array<{
            meta?: {
              regularMarketPrice?: number;
              chartPreviousClose?: number;
              previousClose?: number;
              regularMarketDayHigh?: number;
              regularMarketDayLow?: number;
              regularMarketTime?: number;
            };
          }>;
        };
      };

      const meta = data?.chart?.result?.[0]?.meta;
      const rawPrice = Number(meta?.regularMarketPrice);
      if (!Number.isFinite(rawPrice) || rawPrice < 500 || rawPrice > 5000) continue;

      const rate = round2(rawPrice);
      const rawPrev = Number(meta?.chartPreviousClose ?? meta?.previousClose);
      const previousClose =
        Number.isFinite(rawPrev) && rawPrev >= 500 && rawPrev <= 5000 ? round2(rawPrev) : null;
      const rawLow = Number(meta?.regularMarketDayLow);
      const dayLow =
        Number.isFinite(rawLow) && rawLow >= 500 && rawLow <= 5000 ? round2(rawLow) : null;
      const rawHigh = Number(meta?.regularMarketDayHigh);
      const dayHigh =
        Number.isFinite(rawHigh) && rawHigh >= 500 && rawHigh <= 5000 ? round2(rawHigh) : null;
      const changeNaira = previousClose !== null ? round2(rate - previousClose) : null;
      const changePct =
        previousClose !== null && previousClose > 0
          ? round2(((rate - previousClose) / previousClose) * 100)
          : null;
      const tsSec = Number(meta?.regularMarketTime);
      const updatedAt =
        Number.isFinite(tsSec) && tsSec > 1_000_000_000
          ? new Date(tsSec * 1000).toISOString()
          : new Date().toISOString();

      return {
        rate,
        dayLow,
        dayHigh,
        previousClose,
        changeNaira,
        changePct,
        updatedAt,
        sourceLabel: 'Interbank Indicative Feed (Intraday)',
      };
    } catch (err) {
      console.warn('Intraday USD/NGN fetch failed:', (err as Error).message);
    }
  }

  return null;
}

async function getFxMarketData(forceRefresh = false): Promise<FxApiResponse> {
  if (!forceRefresh && fxCache && Date.now() < fxCache.expiresAt) {
    return fxCache.payload;
  }
  if (!forceRefresh && fxInFlight) {
    return fxInFlight;
  }

  const run = (async (): Promise<FxApiResponse> => {
    const [cbnResult, parallelResult, intradayResult] = await Promise.all([
      fetchLiveCbnUsdHistory(),
      fetchLiveParallelUsdQuote(),
      fetchLiveIntradayUsdQuote(),
    ]);

    const official = cbnResult?.official ?? FALLBACK_FX_SNAPSHOT.official;
    const history = cbnResult?.history ?? FALLBACK_FX_SNAPSHOT.history.slice(0, 20);
    const parallel = parallelResult ?? FALLBACK_FX_SNAPSHOT.parallel;
    const intraday = intradayResult ?? FALLBACK_FX_SNAPSHOT.intraday ?? null;

    const bidGapNaira = round2(parallel.bid - official.bid);
    const offerGapNaira = round2(parallel.offer - official.offer);
    const midGapNaira = round2(parallel.mid - official.mid);
    const midGapPct = official.mid > 0 ? round2((midGapNaira / official.mid) * 100) : 0;

    const payload: FxApiResponse = {
      fetchedAt: new Date().toISOString(),
      liveCbnConnected: Boolean(cbnResult),
      liveParallelConnected: Boolean(parallelResult),
      liveIntradayConnected: Boolean(intradayResult),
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

    fxCache = {
      expiresAt: Date.now() + FX_CACHE_TTL_MS,
      payload,
    };

    return payload;
  })();

  if (!forceRefresh) {
    fxInFlight = run;
  }
  try {
    return await run;
  } finally {
    if (fxInFlight === run) {
      fxInFlight = null;
    }
  }
}

// ============================================================================
// Live Sub-Saharan Africa (SSA) Eurobond Secondary Market Streaming Feed
// Primary universe: African Eurobonds OTC composite (api.africaneurobonds.com)
// Real-time exchange ticks: Onvista European Exchange API (Stuttgart FXplus / Frankfurt / Baader)
// ============================================================================
const EUROBONDS_CACHE_TTL_MS = 45 * 1000; // 45 seconds for live intraday streaming
const EUROBOND_SSA_COUNTRIES = new Map<string, string>([
  ['NIGERIA', 'Nigeria'],
  ['SOUTH AFRICA', 'South Africa'],
  ['KENYA', 'Kenya'],
  ['ANGOLA', 'Angola'],
  ['IVORY COAST', 'Ivory Coast'],
  ['GHANA', 'Ghana'],
  ['SENEGAL', 'Senegal'],
  ['BENIN', 'Benin'],
  ['GABON', 'Gabon'],
  ['CAMEROON', 'Cameroon'],
  ['DR CONGO', 'DR Congo'],
  ['REPUBLIC OF CONGO', 'Republic of Congo'],
  ['ETHIOPIA', 'Ethiopia'],
  ['MOZAMBIQUE', 'Mozambique'],
  ['RWANDA', 'Rwanda'],
  ['ZAMBIA', 'Zambia'],
  ['SUPRANATIONAL', 'Supranational'],
]);

const EUROBOND_COUNTRY_RANK: Record<string, number> = {
  Nigeria: 0,
  'South Africa': 1,
  Kenya: 2,
  Angola: 3,
  'Ivory Coast': 4,
  Ghana: 5,
  Senegal: 6,
  Benin: 7,
  Gabon: 8,
  Cameroon: 9,
  Rwanda: 10,
  Zambia: 11,
  Ethiopia: 12,
  Mozambique: 13,
  'DR Congo': 14,
  'Republic of Congo': 15,
  Supranational: 16,
};

const onvistaIdByIsin = new Map<string, string | null>(
  FALLBACK_EUROBONDS_SNAPSHOT.bonds.map((b) => [b.isin, b.onvistaId])
);

const onvistaLastSnapByIsin = new Map<
  string,
  {
    fetchedAtMs: number;
    last: number | null;
    bid: number | null;
    ask: number | null;
    previousLast: number | null;
    performance: number | null;
    datetimeLast: string | null;
    exchangeName: string | null;
    ytm: number | null;
    spreadBps: number | null;
    spreadBenchmark: string | null;
  }
>();

// Seed initial spread/exchange metadata from verified snapshot
for (const b of FALLBACK_EUROBONDS_SNAPSHOT.bonds) {
  if (b.onvistaId) {
    onvistaLastSnapByIsin.set(b.isin, {
      fetchedAtMs: 0,
      last: b.lastPrice,
      bid: null,
      ask: null,
      previousLast: b.prevClose,
      performance: b.changePrice,
      datetimeLast: b.priceTime,
      exchangeName: b.exchangeName,
      ytm: b.midYield,
      spreadBps: b.spreadBps,
      spreadBenchmark: b.spreadBenchmark,
    });
  }
}

let eurobondsCache: { expiresAt: number; payload: EurobondMarketApiResponse } | null = null;
let eurobondsInFlight: Promise<EurobondMarketApiResponse> | null = null;
let onvistaBatchCursor = 0;

function roundEurobondNumber(value: unknown, decimals = 2): number | null {
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  const factor = 10 ** decimals;
  return Math.round(num * factor) / factor;
}

function mapEurobondIssuerCategory(raw?: string): EurobondIssuerCategory {
  switch (String(raw ?? '').toLowerCase()) {
    case 'sovereign':
      return 'Sovereign';
    case 'corporate':
      return 'Corporate';
    case 'bank':
      return 'Bank';
    case 'quasi_sovereign':
      return 'Quasi-Sovereign';
    case 'supranational':
      return 'Supranational';
    case 'domestic':
      return 'Domestic USD';
    default:
      return 'Sovereign';
  }
}

async function resolveOnvistaBondId(isin: string): Promise<string | null> {
  if (onvistaIdByIsin.has(isin)) {
    return onvistaIdByIsin.get(isin) ?? null;
  }
  try {
    const res = await fetchWithTimeout(
      `https://api.onvista.de/api/v1/instruments/query?searchValue=${encodeURIComponent(isin)}`,
      5000
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      list?: Array<{ entityType?: string; entityValue?: string }>;
    };
    const match = (json.list ?? []).find((x) => x.entityType === 'BOND') ?? json.list?.[0];
    const id = match?.entityValue ? String(match.entityValue) : null;
    onvistaIdByIsin.set(isin, id);
    return id;
  } catch {
    return null;
  }
}

async function refreshOnvistaExchangeBatch(
  isinsWithIds: Array<{ isin: string; onvistaId: string }>,
  batchSize = 18
): Promise<void> {
  if (isinsWithIds.length === 0) return;

  // Always refresh Nigeria sovereigns + a rotating slice of other SSA benchmarks so streaming stays responsive
  const priorityIsins = new Set(
    FALLBACK_EUROBONDS_SNAPSHOT.bonds
      .filter((b) => b.country === 'Nigeria' && b.issuerType === 'Sovereign' && b.onvistaId)
      .slice(0, 8)
      .map((b) => b.isin)
  );

  const selected: Array<{ isin: string; onvistaId: string }> = [];
  const seen = new Set<string>();

  for (const item of isinsWithIds) {
    if (priorityIsins.has(item.isin) && !seen.has(item.isin)) {
      selected.push(item);
      seen.add(item.isin);
    }
  }

  for (let i = 0; i < isinsWithIds.length && selected.length < batchSize; i += 1) {
    const idx = (onvistaBatchCursor + i) % isinsWithIds.length;
    const item = isinsWithIds[idx];
    if (!seen.has(item.isin)) {
      selected.push(item);
      seen.add(item.isin);
    }
  }
  onvistaBatchCursor = (onvistaBatchCursor + Math.max(1, batchSize - priorityIsins.size)) % isinsWithIds.length;

  const nowMs = Date.now();
  await Promise.allSettled(
    selected.map(async ({ isin, onvistaId }) => {
      const existing = onvistaLastSnapByIsin.get(isin);
      if (existing && nowMs - existing.fetchedAtMs < 15_000) return;

      const res = await fetchWithTimeout(
        `https://api.onvista.de/api/v1/bonds/${encodeURIComponent(onvistaId)}/snapshot`,
        6000
      );
      if (!res.ok) return;
      const snap = (await res.json()) as {
        quote?: {
          bid?: number;
          ask?: number;
          last?: number;
          previousLast?: number;
          performance?: number;
          datetimeLast?: string;
          market?: { name?: string };
        };
        quoteList?: {
          list?: Array<{
            bid?: number;
            ask?: number;
            last?: number;
            previousLast?: number;
            performance?: number;
            datetimeLast?: string;
            market?: { name?: string };
          }>;
        };
        bondsFigures?: {
          yieldToMaturity?: number;
          spread?: number;
          nameSpreadBenchmark?: string;
        };
      };

      const candidates = [snap.quote, ...(snap.quoteList?.list ?? [])].filter(
        (q): q is NonNullable<typeof snap.quote> =>
          Boolean(q && typeof q.last === 'number' && Number.isFinite(q.last) && q.last > 5 && q.last < 250)
      );
      candidates.sort((a, b) => {
        const tA = a.datetimeLast ? Date.parse(a.datetimeLast) : 0;
        const tB = b.datetimeLast ? Date.parse(b.datetimeLast) : 0;
        return tB - tA;
      });
      const best = candidates[0];
      const figs = snap.bondsFigures;

      onvistaLastSnapByIsin.set(isin, {
        fetchedAtMs: nowMs,
        last: best ? roundEurobondNumber(best.last, 2) : existing?.last ?? null,
        bid: best && typeof best.bid === 'number' ? roundEurobondNumber(best.bid, 2) : null,
        ask: best && typeof best.ask === 'number' ? roundEurobondNumber(best.ask, 2) : null,
        previousLast:
          best && typeof best.previousLast === 'number'
            ? roundEurobondNumber(best.previousLast, 2)
            : existing?.previousLast ?? null,
        performance:
          best && typeof best.performance === 'number'
            ? roundEurobondNumber(best.performance, 2)
            : existing?.performance ?? null,
        datetimeLast: best?.datetimeLast ?? existing?.datetimeLast ?? null,
        exchangeName: best?.market?.name ?? existing?.exchangeName ?? null,
        ytm:
          typeof figs?.yieldToMaturity === 'number' &&
          Number.isFinite(figs.yieldToMaturity) &&
          figs.yieldToMaturity > 0 &&
          figs.yieldToMaturity < 80
            ? roundEurobondNumber(figs.yieldToMaturity, 2)
            : existing?.ytm ?? null,
        spreadBps:
          typeof figs?.spread === 'number' && Number.isFinite(figs.spread)
            ? Math.round(figs.spread * 100)
            : existing?.spreadBps ?? null,
        spreadBenchmark: figs?.nameSpreadBenchmark ?? existing?.spreadBenchmark ?? null,
      });
    })
  );
}

interface RawAfricanEurobondRow {
  isin?: string;
  name?: string;
  ticker?: string;
  country?: string;
  issuer?: string;
  issuer_type?: string;
  currency?: string;
  coupon_rate?: number;
  maturity_date?: string;
  wal_years?: number | null;
  amount_outstanding?: number | null;
  current_outstanding?: number | null;
  bid_price?: number | null;
  ask_price?: number | null;
  bid_yield?: number | null;
  ask_yield?: number | null;
  daily_change?: number | null;
  prev_close?: number | null;
  price_date?: string | null;
  base_date?: string | null;
  price_time?: string | null;
  rejected?: boolean;
  distressed?: boolean;
}

async function getEurobondMarketData(forceRefresh = false): Promise<EurobondMarketApiResponse> {
  if (!forceRefresh && eurobondsCache && Date.now() < eurobondsCache.expiresAt) {
    return eurobondsCache.payload;
  }
  if (!forceRefresh && eurobondsInFlight) {
    return eurobondsInFlight;
  }

  const run = (async (): Promise<EurobondMarketApiResponse> => {
    const todayIso = new Date().toISOString().slice(0, 10);
    let rawBonds: RawAfricanEurobondRow[] = [];
    let liveConnected = false;

    try {
      const res = await fetchWithTimeout('https://api.africaneurobonds.com/bonds', 12000);
      if (res.ok) {
        const json = (await res.json()) as { bonds?: RawAfricanEurobondRow[] };
        if (Array.isArray(json.bonds) && json.bonds.length > 0) {
          rawBonds = json.bonds.filter(
            (b) =>
              Boolean(b.isin) &&
              EUROBOND_SSA_COUNTRIES.has(String(b.country ?? '').toUpperCase()) &&
              !b.rejected &&
              b.bid_price != null &&
              b.ask_price != null
          );
          liveConnected = rawBonds.length > 0;
        }
      }
    } catch (err) {
      console.warn('Live SSA Eurobond primary feed error, using verified snapshot:', err);
    }

    if (!liveConnected) {
      // Refresh live Onvista exchange ticks on top of verified snapshot
      const withIds = FALLBACK_EUROBONDS_SNAPSHOT.bonds
        .filter((b): b is EurobondQuote & { onvistaId: string } => Boolean(b.onvistaId))
        .map((b) => ({ isin: b.isin, onvistaId: b.onvistaId }));
      await refreshOnvistaExchangeBatch(withIds, 20);
      const refreshedFallback: EurobondMarketApiResponse = {
        ...FALLBACK_EUROBONDS_SNAPSHOT,
        fetchedAt: new Date().toISOString(),
        liveConnected: onvistaLastSnapByIsin.size > 0,
      };
      eurobondsCache = { expiresAt: Date.now() + EUROBONDS_CACHE_TTL_MS, payload: refreshedFallback };
      return refreshedFallback;
    }

    // Resolve Onvista IDs for any newly discovered SSA ISINs (bounded to 8 per cycle)
    const unknownIsins = rawBonds
      .map((b) => String(b.isin))
      .filter((isin) => !onvistaIdByIsin.has(isin))
      .slice(0, 8);
    if (unknownIsins.length > 0) {
      await Promise.allSettled(unknownIsins.map((isin) => resolveOnvistaBondId(isin)));
    }

    const withIds: Array<{ isin: string; onvistaId: string }> = [];
    for (const b of rawBonds) {
      const isin = String(b.isin);
      const oid = onvistaIdByIsin.get(isin);
      if (oid) withIds.push({ isin, onvistaId: oid });
    }
    await refreshOnvistaExchangeBatch(withIds, 18);

    let maxDate = FALLBACK_EUROBONDS_SNAPSHOT.asOfDate;
    const bonds: EurobondQuote[] = rawBonds.map((b) => {
      const isin = String(b.isin);
      const country =
        EUROBOND_SSA_COUNTRIES.get(String(b.country ?? '').toUpperCase()) ?? String(b.country ?? '');
      const onvistaId = onvistaIdByIsin.get(isin) ?? null;
      const exSnap = onvistaLastSnapByIsin.get(isin) ?? null;

      const otcBid = roundEurobondNumber(b.bid_price, 2) ?? 0;
      const otcAsk = roundEurobondNumber(b.ask_price, 2) ?? otcBid;
      const otcMid = roundEurobondNumber((otcBid + otcAsk) / 2, 2) ?? otcBid;
      const otcBidYield = b.bid_yield != null ? roundEurobondNumber(Number(b.bid_yield) * 100, 2) : null;
      const otcAskYield = b.ask_yield != null ? roundEurobondNumber(Number(b.ask_yield) * 100, 2) : null;
      const otcMidYield =
        otcBidYield !== null && otcAskYield !== null
          ? roundEurobondNumber((otcBidYield + otcAskYield) / 2, 2)
          : exSnap?.ytm ?? null;

      const otcDate = b.price_date || b.base_date || todayIso;
      const otcTime = b.price_time || `${otcDate}T19:00:00.000Z`;
      const exTimeMs = exSnap?.datetimeLast ? Date.parse(exSnap.datetimeLast) : 0;
      const otcTimeMs = Date.parse(otcTime);
      const exchangeIsFresher =
        Boolean(exSnap?.last) && Number.isFinite(exTimeMs) && exTimeMs > otcTimeMs;

      let bidPrice = otcBid;
      let askPrice = otcAsk;
      let midPrice = otcMid;
      let lastPrice = exSnap?.last ?? otcMid;
      let bidYield = otcBidYield;
      let askYield = otcAskYield;
      let midYield = otcMidYield;
      let changePrice = roundEurobondNumber(b.daily_change, 2);
      let prevClose = roundEurobondNumber(b.prev_close, 2);
      let priceDate = otcDate;
      let priceTime = otcTime;

      if (exchangeIsFresher && exSnap && exSnap.last !== null) {
        const halfSpread = Math.max(0.15, Math.min(0.6, (otcAsk - otcBid) / 2 || 0.25));
        bidPrice = exSnap.bid ?? roundEurobondNumber(exSnap.last - halfSpread, 2) ?? otcBid;
        askPrice = exSnap.ask ?? roundEurobondNumber(exSnap.last + halfSpread, 2) ?? otcAsk;
        midPrice = roundEurobondNumber((bidPrice + askPrice) / 2, 2) ?? exSnap.last;
        lastPrice = exSnap.last;
        if (exSnap.ytm !== null) {
          const halfY =
            otcBidYield !== null && otcAskYield !== null
              ? Math.max(0.05, Math.min(0.35, Math.abs(otcBidYield - otcAskYield) / 2))
              : 0.08;
          midYield = exSnap.ytm;
          bidYield = roundEurobondNumber(exSnap.ytm + halfY, 2);
          askYield = roundEurobondNumber(Math.max(0, exSnap.ytm - halfY), 2);
        }
        changePrice = exSnap.performance ?? changePrice;
        prevClose = exSnap.previousLast ?? prevClose;
        if (exSnap.datetimeLast) {
          priceDate = exSnap.datetimeLast.slice(0, 10);
          priceTime = exSnap.datetimeLast;
        }
      }

      if (priceDate > maxDate) maxDate = priceDate;

      const matIso = b.maturity_date || '2099-12-31';
      const matMs = Date.parse(`${matIso}T00:00:00Z`);
      const nowDayMs = Date.parse(`${todayIso}T00:00:00Z`);
      const yearsToMaturity =
        Number.isFinite(matMs) && Number.isFinite(nowDayMs)
          ? Math.max(0, roundEurobondNumber((matMs - nowDayMs) / (365.25 * 86_400_000), 2) ?? 0)
          : 0;

      const rawOut = b.current_outstanding ?? b.amount_outstanding ?? null;

      return {
        id: isin,
        isin,
        onvistaId,
        name: String(b.name || b.ticker || isin).replace(/\s+(USD|EUR)$/, ''),
        country,
        issuer: b.issuer || country,
        issuerType: mapEurobondIssuerCategory(b.issuer_type),
        currency: b.currency === 'EUR' ? 'EUR' : 'USD',
        couponRate: roundEurobondNumber(Number(b.coupon_rate ?? 0) * 100, 3) ?? 0,
        maturityDate: matIso,
        yearsToMaturity,
        walYears: b.wal_years != null ? roundEurobondNumber(b.wal_years, 2) : null,
        amountOutstandingMn: rawOut != null ? roundEurobondNumber(Number(rawOut) / 1e6, 1) : null,
        bidPrice,
        askPrice,
        midPrice,
        lastPrice,
        bidYield,
        askYield,
        midYield,
        spreadBps: exSnap?.spreadBps ?? null,
        spreadBenchmark: exSnap?.spreadBenchmark ?? null,
        changePrice,
        prevClose,
        priceDate,
        priceTime,
        exchangeName: exSnap?.exchangeName ?? (onvistaId ? 'Frankfurt / Stuttgart' : 'OTC Composite'),
        quoteSource: onvistaId && exSnap?.last != null ? 'Live Exchange' : 'OTC Composite',
        distressed: Boolean(b.distressed),
      };
    });

    bonds.sort((a, b) => {
      const rA = EUROBOND_COUNTRY_RANK[a.country] ?? 99;
      const rB = EUROBOND_COUNTRY_RANK[b.country] ?? 99;
      if (rA !== rB) return rA - rB;
      const sovA = a.issuerType === 'Sovereign' ? 0 : 1;
      const sovB = b.issuerType === 'Sovereign' ? 0 : 1;
      if (sovA !== sovB) return sovA - sovB;
      return a.maturityDate.localeCompare(b.maturityDate);
    });

    const payload: EurobondMarketApiResponse = {
      fetchedAt: new Date().toISOString(),
      asOfDate: maxDate,
      liveConnected,
      streamingVenueCount: bonds.filter((b) => Boolean(b.onvistaId)).length,
      bonds,
    };

    eurobondsCache = { expiresAt: Date.now() + EUROBONDS_CACHE_TTL_MS, payload };
    return payload;
  })();

  if (!forceRefresh) {
    eurobondsInFlight = run;
  }
  try {
    return await run;
  } finally {
    if (eurobondsInFlight === run) {
      eurobondsInFlight = null;
    }
  }
}

async function startServer() {
  const app = express();

  app.use('/api', (_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    next();
  });

  app.get('/api/auctions', async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === 'true';
      const payload = await getLiveAuctions(forceRefresh);
      res.setHeader('Cache-Control', 'no-store');
      res.json(payload);
    } catch (error) {
      console.error('Error serving /api/auctions:', error);
      res.status(500).json({ error: 'Failed to load auction results' });
    }
  });

  app.get('/api/next-auction', async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === 'true';
      const payload = await refreshNextAuction(forceRefresh);
      res.setHeader('Cache-Control', 'no-store');
      res.json(payload);
    } catch (error) {
      console.error('Error serving /api/next-auction:', error);
      res.status(500).json({ error: 'Failed to search upcoming auction schedule' });
    }
  });

  app.get('/api/calendars', async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === 'true';
      const payload = await getQuarterlyCalendars(forceRefresh);
      res.setHeader('Cache-Control', 'no-store');
      res.json(payload);
    } catch (error) {
      console.error('Error serving /api/calendars:', error);
      res.status(500).json({ error: 'Failed to load quarterly issuance calendars' });
    }
  });

  app.get('/api/maturities', async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === 'true';
      const payload = await getUpcomingMaturities(forceRefresh);
      res.setHeader('Cache-Control', 'no-store');
      res.json(payload);
    } catch (error) {
      console.error('Error serving /api/maturities:', error);
      res.status(500).json({ error: 'Failed to load upcoming maturities' });
    }
  });

  app.get('/api/secondary-market', async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === 'true';
      const payload = await getSecondaryMarketData(forceRefresh);
      res.setHeader('Cache-Control', 'no-store');
      res.json(payload);
    } catch (error) {
      console.error('Error serving /api/secondary-market:', error);
      res.status(500).json({ error: 'Failed to load secondary market closing quotes' });
    }
  });

  app.get('/api/fx', async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === 'true';
      const payload = await getFxMarketData(forceRefresh);
      res.setHeader('Cache-Control', 'no-store');
      res.json(payload);
    } catch (error) {
      console.error('Error serving /api/fx:', error);
      res.status(500).json({ error: 'Failed to load USD/NGN FX quotes' });
    }
  });

  app.get('/api/special-omo', async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === 'true';
      const bills = await getActiveSpecialOmoBills(forceRefresh);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ bills });
    } catch (error) {
      console.error('Error serving /api/special-omo:', error);
      res.status(500).json({ error: 'Failed to load Special OMO bills' });
    }
  });

  app.get('/api/eurobonds', async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === 'true';
      const payload = await getEurobondMarketData(forceRefresh);
      res.setHeader('Cache-Control', 'no-store');
      res.json(payload);
    } catch (error) {
      console.error('Error serving /api/eurobonds:', error);
      res.status(500).json({ error: 'Failed to load SSA Eurobond secondary market quotes' });
    }
  });

  app.get('/api/eurobonds/stream', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let closed = false;
    const pushSnapshot = async (forceRefresh: boolean) => {
      if (closed) return;
      try {
        const payload = await getEurobondMarketData(forceRefresh);
        if (!closed) {
          res.write(`event: quotes\ndata: ${JSON.stringify(payload)}\n\n`);
        }
      } catch {
        // Skip failed tick and retry on next interval
      }
    };

    void pushSnapshot(false);
    const tickTimer = setInterval(() => {
      void pushSnapshot(true);
    }, 25_000);
    const pingTimer = setInterval(() => {
      if (!closed) res.write(': keepalive\n\n');
    }, 15_000);

    req.on('close', () => {
      closed = true;
      clearInterval(tickTimer);
      clearInterval(pingTimer);
      res.end();
    });
  });

  const distDir = path.resolve(__dirname, 'dist');
  const serveBuiltDist =
    process.env.NODE_ENV === 'production' ||
    (process.env.npm_lifecycle_event === 'start' &&
      fs.existsSync(path.join(distDir, 'index.html')));

  if (!serveBuiltDist) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NairaAuctions server listening on http://0.0.0.0:${PORT}`);
    // Warm up FX and SSA Eurobonds independently right on boot
    void getFxMarketData(false).catch(() => undefined);
    void getEurobondMarketData(false).catch(() => undefined);
    void getLiveAuctions(false)
      .then(() =>
        Promise.allSettled([
          getSecondaryMarketData(false),
          getUpcomingMaturities(false),
          getQuarterlyCalendars(false),
        ])
      )
      .catch(() => undefined);
    // Start warming up the upcoming auction schedule automatically in the background
    scheduleNextAuctionRefresh(1500);
    // Automated daily OpenFIGI sync for future non-Tuesday Special OMO bills
    setTimeout(() => {
      void getActiveSpecialOmoBills(true).catch(() => undefined);
    }, 3000);
    setInterval(() => {
      void getActiveSpecialOmoBills(true).catch(() => undefined);
    }, OPENFIGI_SPECIAL_OMO_TTL_MS);
  });
}

startServer();
