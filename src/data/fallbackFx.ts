import type { FxApiResponse } from '../types/auction.ts';

/**
 * Verified USD/NGN official (CBN NFEM) and Lagos parallel market snapshot.
 * Automatically replaced at runtime by live /api/fx data from CBN & Lagos market feeds.
 */
export const FALLBACK_FX_SNAPSHOT: FxApiResponse = {
  "fetchedAt": "2026-12-23T18:25:12.138Z",
  "liveCbnConnected": true,
  "liveParallelConnected": true,
  "liveIntradayConnected": true,
  "intraday": {
    "rate": 1398.08,
    "dayLow": 1391.75,
    "dayHigh": 1399.01,
    "previousClose": 1397.25,
    "changeNaira": 0.83,
    "changePct": 0.06,
    "updatedAt": "2026-12-23T16:52:22.000Z",
    "sourceLabel": "Interbank Indicative Feed (Intraday)"
  },
  "official": {
    "bid": 1398.94,
    "offer": 1399.94,
    "mid": 1399.44,
    "spread": 1,
    "asOfDate": "2026-12-23",
    "changeNaira": 1.35,
    "changePct": 0.1,
    "sourceLabel": "CBN Official Spot Close (NFEM)"
  },
  "parallel": {
    "bid": 1490,
    "offer": 1510,
    "mid": 1500,
    "spread": 20,
    "asOfDate": "2026-12-23",
    "changeNaira": 0,
    "changePct": 0,
    "sourceLabel": "Lagos Parallel Market (BDC / Street)"
  },
  "premium": {
    "bidGapNaira": 91.06,
    "offerGapNaira": 110.06,
    "midGapNaira": 100.56,
    "midGapPct": 7.19
  },
  "history": [
    {
      "date": "2026-12-23",
      "bid": 1398.94,
      "mid": 1399.44,
      "offer": 1399.94,
      "changeNaira": 1.35,
      "changePct": 0.1
    },
    {
      "date": "2026-12-22",
      "bid": 1397.59,
      "mid": 1398.09,
      "offer": 1398.59,
      "changeNaira": -0.1,
      "changePct": -0.01
    },
    {
      "date": "2026-12-21",
      "bid": 1397.69,
      "mid": 1398.19,
      "offer": 1398.69,
      "changeNaira": 1.7,
      "changePct": 0.12
    },
    {
      "date": "2026-12-18",
      "bid": 1395.99,
      "mid": 1396.49,
      "offer": 1396.99,
      "changeNaira": 0.28,
      "changePct": 0.02
    },
    {
      "date": "2026-12-17",
      "bid": 1395.71,
      "mid": 1396.21,
      "offer": 1396.71,
      "changeNaira": -2.67,
      "changePct": -0.19
    },
    {
      "date": "2026-12-16",
      "bid": 1398.38,
      "mid": 1398.88,
      "offer": 1399.38,
      "changeNaira": 0.7,
      "changePct": 0.05
    },
    {
      "date": "2026-12-15",
      "bid": 1397.68,
      "mid": 1398.18,
      "offer": 1398.68,
      "changeNaira": 1.15,
      "changePct": 0.08
    },
    {
      "date": "2026-12-14",
      "bid": 1396.53,
      "mid": 1397.03,
      "offer": 1397.53,
      "changeNaira": 1.04,
      "changePct": 0.07
    },
    {
      "date": "2026-12-11",
      "bid": 1395.49,
      "mid": 1395.99,
      "offer": 1396.49,
      "changeNaira": 1.2,
      "changePct": 0.09
    },
    {
      "date": "2026-12-10",
      "bid": 1394.29,
      "mid": 1394.79,
      "offer": 1395.29,
      "changeNaira": 1.62,
      "changePct": 0.12
    },
    {
      "date": "2026-12-09",
      "bid": 1392.67,
      "mid": 1393.17,
      "offer": 1393.67,
      "changeNaira": 3.71,
      "changePct": 0.27
    },
    {
      "date": "2026-12-08",
      "bid": 1388.96,
      "mid": 1389.46,
      "offer": 1389.96,
      "changeNaira": 2.32,
      "changePct": 0.17
    },
    {
      "date": "2026-12-07",
      "bid": 1386.64,
      "mid": 1387.14,
      "offer": 1387.64,
      "changeNaira": 2.07,
      "changePct": 0.15
    },
    {
      "date": "2026-12-04",
      "bid": 1384.57,
      "mid": 1385.07,
      "offer": 1385.57,
      "changeNaira": 1.01,
      "changePct": 0.07
    },
    {
      "date": "2026-12-03",
      "bid": 1383.56,
      "mid": 1384.06,
      "offer": 1384.56,
      "changeNaira": 2.52,
      "changePct": 0.18
    },
    {
      "date": "2026-12-02",
      "bid": 1381.04,
      "mid": 1381.54,
      "offer": 1382.04,
      "changeNaira": 1.49,
      "changePct": 0.11
    },
    {
      "date": "2026-12-01",
      "bid": 1379.55,
      "mid": 1380.05,
      "offer": 1380.55,
      "changeNaira": -0.74,
      "changePct": -0.05
    },
    {
      "date": "2026-11-30",
      "bid": 1380.29,
      "mid": 1380.79,
      "offer": 1381.29,
      "changeNaira": 13.84,
      "changePct": 1.01
    },
    {
      "date": "2026-11-27",
      "bid": 1366.45,
      "mid": 1366.95,
      "offer": 1367.45,
      "changeNaira": -20.44,
      "changePct": -1.47
    },
    {
      "date": "2026-11-26",
      "bid": 1386.89,
      "mid": 1387.39,
      "offer": 1387.89,
      "changeNaira": -4.36,
      "changePct": -0.31
    }
  ]
};
