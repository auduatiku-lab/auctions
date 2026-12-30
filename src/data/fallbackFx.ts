import type { FxApiResponse } from '../types/auction.ts';

/**
 * Verified USD/NGN official (CBN NFEM) and Lagos parallel market snapshot.
 * Automatically synced from CBN & Lagos market feeds and replaced live at runtime.
 */
export const FALLBACK_FX_SNAPSHOT: FxApiResponse = {
  "fetchedAt": "2026-12-30T15:39:27.728Z",
  "liveCbnConnected": true,
  "liveParallelConnected": true,
  "liveIntradayConnected": true,
  "intraday": {
    "rate": 1383.87,
    "dayLow": 1383.87,
    "dayHigh": 1385.95,
    "previousClose": 1385.95,
    "changeNaira": -2.08,
    "changePct": -0.15,
    "updatedAt": "2026-12-30T14:09:27.000Z",
    "sourceLabel": "Interbank Indicative Feed (Intraday)"
  },
  "official": {
    "bid": 1386.11,
    "offer": 1387.11,
    "mid": 1386.61,
    "spread": 1,
    "asOfDate": "2026-12-30",
    "changeNaira": -3.79,
    "changePct": -0.27,
    "sourceLabel": "CBN Official Spot Close (NFEM)"
  },
  "parallel": {
    "bid": 1492,
    "offer": 1510,
    "mid": 1501,
    "spread": 18,
    "asOfDate": "2026-12-30",
    "changeNaira": 0,
    "changePct": 0,
    "sourceLabel": "Lagos Parallel Market (BDC / Street)"
  },
  "premium": {
    "bidGapNaira": 105.89,
    "offerGapNaira": 122.89,
    "midGapNaira": 114.39,
    "midGapPct": 8.25
  },
  "history": [
    {
      "date": "2026-12-30",
      "bid": 1386.11,
      "mid": 1386.61,
      "offer": 1387.11,
      "changeNaira": -3.79,
      "changePct": -0.27
    },
    {
      "date": "2026-12-29",
      "bid": 1389.9,
      "mid": 1390.4,
      "offer": 1390.9,
      "changeNaira": -6.56,
      "changePct": -0.47
    },
    {
      "date": "2026-12-24",
      "bid": 1396.46,
      "mid": 1396.96,
      "offer": 1397.46,
      "changeNaira": -2.48,
      "changePct": -0.18
    },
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
    }
  ]
};
