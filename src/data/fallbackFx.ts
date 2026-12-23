import type { FxApiResponse, FxHistoryRow } from '../types/auction.ts';

const RAW_OFFICIAL_HISTORY: Array<{ date: string; bid: number; mid: number; offer: number }> = [
  { date: '2026-12-22', bid: 1397.59, mid: 1398.09, offer: 1398.59 },
  { date: '2026-12-21', bid: 1397.69, mid: 1398.19, offer: 1398.69 },
  { date: '2026-12-18', bid: 1395.99, mid: 1396.49, offer: 1396.99 },
  { date: '2026-12-17', bid: 1395.71, mid: 1396.21, offer: 1396.71 },
  { date: '2026-12-16', bid: 1398.38, mid: 1398.88, offer: 1399.38 },
  { date: '2026-12-15', bid: 1397.68, mid: 1398.18, offer: 1398.68 },
  { date: '2026-12-14', bid: 1396.53, mid: 1397.03, offer: 1397.53 },
  { date: '2026-12-11', bid: 1395.49, mid: 1395.99, offer: 1396.49 },
  { date: '2026-12-10', bid: 1394.29, mid: 1394.79, offer: 1395.29 },
  { date: '2026-12-09', bid: 1392.67, mid: 1393.17, offer: 1393.67 },
  { date: '2026-12-08', bid: 1388.96, mid: 1389.46, offer: 1389.96 },
  { date: '2026-12-07', bid: 1386.64, mid: 1387.14, offer: 1387.64 },
  { date: '2026-12-04', bid: 1384.57, mid: 1385.07, offer: 1385.57 },
  { date: '2026-12-03', bid: 1383.56, mid: 1384.06, offer: 1384.56 },
  { date: '2026-12-02', bid: 1381.04, mid: 1381.54, offer: 1382.04 },
  { date: '2026-12-01', bid: 1379.55, mid: 1380.05, offer: 1380.55 },
  { date: '2026-11-30', bid: 1380.29, mid: 1380.79, offer: 1381.29 },
  { date: '2026-11-27', bid: 1366.45, mid: 1366.95, offer: 1367.45 },
  { date: '2026-11-26', bid: 1386.89, mid: 1387.39, offer: 1387.89 },
  { date: '2026-11-25', bid: 1391.25, mid: 1391.75, offer: 1392.25 },
  { date: '2026-11-24', bid: 1393.12, mid: 1393.62, offer: 1394.12 },
];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

const HISTORY_WITH_DELTAS: FxHistoryRow[] = RAW_OFFICIAL_HISTORY.map((row, idx) => {
  const prev = RAW_OFFICIAL_HISTORY[idx + 1];
  const changeNaira = prev ? round2(row.mid - prev.mid) : null;
  const changePct = prev && prev.mid > 0 ? round2(((row.mid - prev.mid) / prev.mid) * 100) : null;
  return {
    ...row,
    changeNaira,
    changePct,
  };
});

export const FALLBACK_FX_SNAPSHOT: FxApiResponse = {
  fetchedAt: '2026-12-23T12:16:00.000Z',
  liveCbnConnected: false,
  liveParallelConnected: false,
  liveIntradayConnected: false,
  intraday: {
    rate: 1395.28,
    dayLow: 1391.75,
    dayHigh: 1398.53,
    previousClose: 1397.25,
    changeNaira: -1.97,
    changePct: -0.14,
    updatedAt: '2026-12-23T12:15:42.000Z',
    sourceLabel: 'Interbank Indicative Feed (Intraday)',
  },
  official: {
    bid: 1397.59,
    offer: 1398.59,
    mid: 1398.09,
    spread: 1.0,
    asOfDate: '2026-12-22',
    changeNaira: -0.1,
    changePct: -0.01,
    sourceLabel: 'CBN Official Spot Close (NFEM)',
  },
  parallel: {
    bid: 1490.0,
    offer: 1510.0,
    mid: 1500.0,
    spread: 20.0,
    asOfDate: '2026-12-23',
    changeNaira: -15.15,
    changePct: -1.0,
    sourceLabel: 'Lagos Parallel Market (BDC / Street)',
  },
  premium: {
    bidGapNaira: 92.41,
    offerGapNaira: 111.41,
    midGapNaira: 101.91,
    midGapPct: 7.29,
  },
  history: HISTORY_WITH_DELTAS.slice(0, 20),
};
