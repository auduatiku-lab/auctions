import {
  FALLBACK_CALENDARS_SNAPSHOT,
  FALLBACK_SECONDARY_SNAPSHOT,
  FALLBACK_UNEXPIRED_BILLS,
} from '../data/fallbackSnapshots.ts';
import { FGN_BOND_TOTAL_ISSUANCE_BN } from '../data/bondIssuance.ts';
import { SPECIAL_OMO_BILLS } from '../data/specialOmoBills.ts';
import type {
  CalendarsApiResponse,
  InstrumentType,
  MaturitiesApiResponse,
  SecondaryMarketApiResponse,
  UpcomingMarketEvent,
  UpcomingMaturityEvent,
  WeeklyMaturityBucket,
} from '../types/auction.ts';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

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

function formatShortNairaFromBn(bn: number): string {
  if (bn >= 1000) return `₦${(bn / 1000).toFixed(2)}T`;
  return `₦${bn.toLocaleString('en-US', { maximumFractionDigits: 2 })}B`;
}

const ACTIVE_BONDS = [
  { securityName: '12.1493% FGN JUL 2034', couponRatePct: 12.1493, maturityMonth: 7, maturityDay: 18, maturityYear: 2034, outstandingBn: 1075.92 },
  { securityName: '13.00% FGN JAN 2042', couponRatePct: 13.0, maturityMonth: 1, maturityDay: 21, maturityYear: 2042, outstandingBn: 1471.56 },
  { securityName: '22.60% FGN JAN 2035', couponRatePct: 22.6, maturityMonth: 1, maturityDay: 29, maturityYear: 2035, outstandingBn: FGN_BOND_TOTAL_ISSUANCE_BN['22.60% FGN JAN 2035'] ?? 1287.38 },
  { securityName: '18.50% FGN FEB 2031', couponRatePct: 18.5, maturityMonth: 2, maturityDay: 21, maturityYear: 2031, outstandingBn: FGN_BOND_TOTAL_ISSUANCE_BN['18.50% FGN FEB 2031'] ?? 3128.93 },
  { securityName: '19.00% FGN FEB 2034', couponRatePct: 19.0, maturityMonth: 2, maturityDay: 21, maturityYear: 2034, outstandingBn: FGN_BOND_TOTAL_ISSUANCE_BN['19.00% FGN FEB 2034'] ?? 2787.7 },
  { securityName: '13.98% FGN FEB 2028', couponRatePct: 13.98, maturityMonth: 2, maturityDay: 23, maturityYear: 2028, outstandingBn: 1510.17 },
  { securityName: '17.945% FGN AUG 2030', couponRatePct: 17.945, maturityMonth: 8, maturityDay: 27, maturityYear: 2030, outstandingBn: 1103.72 },
  { securityName: '16.2884% FGN MAR 2027', couponRatePct: 16.2884, maturityMonth: 3, maturityDay: 17, maturityYear: 2027, outstandingBn: 928.39 },
  { securityName: '12.40% FGN MAR 2036', couponRatePct: 12.4, maturityMonth: 3, maturityDay: 18, maturityYear: 2036, outstandingBn: 926.14 },
  { securityName: '21.00% FGN MAR 2028', couponRatePct: 21.0, maturityMonth: 3, maturityDay: 20, maturityYear: 2028, outstandingBn: 837.36 },
  { securityName: '16.79% FGN SEP 2036', couponRatePct: 16.79, maturityMonth: 9, maturityDay: 16, maturityYear: 2036, outstandingBn: FGN_BOND_TOTAL_ISSUANCE_BN['16.79% FGN SEP 2036'] ?? 2069.94 },
  { securityName: '12.50% FGN MAR 2035', couponRatePct: 12.5, maturityMonth: 3, maturityDay: 27, maturityYear: 2035, outstandingBn: 970.25 },
  { securityName: '12.98% FGN MAR 2050', couponRatePct: 12.98, maturityMonth: 3, maturityDay: 27, maturityYear: 2050, outstandingBn: 1480.85 },
  { securityName: '19.30% FGN APR 2029', couponRatePct: 19.3, maturityMonth: 4, maturityDay: 17, maturityYear: 2029, outstandingBn: 1447.11 },
  { securityName: '16.2499% FGN APR 2037', couponRatePct: 16.2499, maturityMonth: 4, maturityDay: 18, maturityYear: 2037, outstandingBn: FGN_BOND_TOTAL_ISSUANCE_BN['16.2499% FGN APR 2037'] ?? 3385.95 },
  { securityName: '14.55% FGN APR 2029', couponRatePct: 14.55, maturityMonth: 4, maturityDay: 26, maturityYear: 2029, outstandingBn: 963.75 },
  { securityName: '14.80% FGN APR 2049', couponRatePct: 14.8, maturityMonth: 4, maturityDay: 26, maturityYear: 2049, outstandingBn: 1475.1 },
  { securityName: '12.50% FGN APR 2032', couponRatePct: 12.5, maturityMonth: 4, maturityDay: 27, maturityYear: 2032, outstandingBn: 1380.42 },
  { securityName: '19.89% FGN MAY 2033', couponRatePct: 19.89, maturityMonth: 5, maturityDay: 15, maturityYear: 2033, outstandingBn: 4463.06 },
  { securityName: '14.70% FGN JUN 2033', couponRatePct: 14.7, maturityMonth: 6, maturityDay: 21, maturityYear: 2033, outstandingBn: 331.91 },
  { securityName: '15.45% FGN JUN 2038', couponRatePct: 15.45, maturityMonth: 6, maturityDay: 21, maturityYear: 2038, outstandingBn: FGN_BOND_TOTAL_ISSUANCE_BN['15.45% FGN JUN 2038'] ?? 3480.02 },
  { securityName: '15.70% FGN JUN 2053', couponRatePct: 15.7, maturityMonth: 6, maturityDay: 21, maturityYear: 2053, outstandingBn: 1770.16 },
  { securityName: '17.95% FGN JUN 2032', couponRatePct: 17.95, maturityMonth: 6, maturityDay: 25, maturityYear: 2032, outstandingBn: FGN_BOND_TOTAL_ISSUANCE_BN['17.95% FGN JUN 2032'] ?? 2290.46 },
];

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
  { category: 'SUKUK', securityName: '11.20% FGN SUKUK JUN 2027', ratePct: 11.2, rateKind: 'rental', sizeBn: 162.56, maturityMonth: 6, maturityDay: 16, maturityYear: 2027 },
  { category: 'SUKUK', securityName: '13.00% FGN SUKUK DEC 2031', ratePct: 13.0, rateKind: 'rental', sizeBn: 250.0, maturityMonth: 12, maturityDay: 29, maturityYear: 2031 },
  { category: 'SUKUK', securityName: '15.64% FGN SUKUK DEC 2032', ratePct: 15.64, rateKind: 'rental', sizeBn: 130.0, maturityMonth: 12, maturityDay: 2, maturityYear: 2032 },
  { category: 'SUKUK', securityName: '15.75% FGN SUKUK OCT 2033', ratePct: 15.75, rateKind: 'rental', sizeBn: 350.0, maturityMonth: 10, maturityDay: 13, maturityYear: 2033 },
  { category: 'SUKUK', securityName: '19.75% FGN SUKUK MAY 2032', ratePct: 19.75, rateKind: 'rental', sizeBn: 300.0, maturityMonth: 5, maturityDay: 21, maturityYear: 2032 },
  { category: 'GREEN', securityName: '18.95% FGN GREEN BOND JUN 2030', ratePct: 18.95, rateKind: 'coupon', sizeBn: 47.36, maturityMonth: 6, maturityDay: 23, maturityYear: 2030 },
];

export function getFallbackCalendars(): CalendarsApiResponse {
  return FALLBACK_CALENDARS_SNAPSHOT;
}

export function getFallbackSecondaryMarket(): SecondaryMarketApiResponse {
  const todayIso = new Date().toISOString().slice(0, 10);
  const bills = FALLBACK_SECONDARY_SNAPSHOT.bills
    .filter((b) => b.maturityDate > todayIso)
    .map((b) => ({
      ...b,
      daysToMaturity: Math.max(1, isoDiffDays(todayIso, b.maturityDate)),
    }));
  const bonds = FALLBACK_SECONDARY_SNAPSHOT.bonds
    .filter((b) => b.maturityDate > todayIso)
    .map((b) => ({
      ...b,
      yearsToMaturity: round2(Math.max(0.05, isoDiffDays(todayIso, b.maturityDate) / 365.25)),
    }));
  return {
    ...FALLBACK_SECONDARY_SNAPSHOT,
    bills,
    bonds,
  };
}

export function getFallbackNextAuction(): {
  status: 'ready';
  checkedAt: string;
  error: null;
  byType: Record<
    'ALL' | InstrumentType,
    {
      instrument: InstrumentType | null;
      available: boolean;
      auctionDate: string | null;
      totalOffer: string | null;
      offerSummary: string | null;
    }
  >;
} {
  const todayIso = new Date().toISOString().slice(0, 10);
  const dec23Valid = todayIso <= '2026-12-23';
  const ntbEntry = dec23Valid
    ? {
        instrument: 'NTB' as const,
        available: true,
        auctionDate: '2026-12-23',
        totalOffer: '₦1.00T',
        offerSummary:
          '91-day (₦100B), 182-day (₦100B), and 364-day (₦800B) bills (settlement Dec 24, 2026)',
      }
    : {
        instrument: 'NTB' as const,
        available: false,
        auctionDate: null,
        totalOffer: null,
        offerSummary: null,
      };
  return {
    status: 'ready',
    checkedAt: new Date().toISOString(),
    error: null,
    byType: {
      ALL: dec23Valid
        ? ntbEntry
        : { instrument: null, available: false, auctionDate: null, totalOffer: null, offerSummary: null },
      NTB: ntbEntry,
      OMO: { instrument: 'OMO', available: false, auctionDate: null, totalOffer: null, offerSummary: null },
      BOND: { instrument: 'BOND', available: false, auctionDate: null, totalOffer: null, offerSummary: null },
    },
  };
}

export function getFallbackMaturities(): MaturitiesApiResponse {
  const windowStart = new Date().toISOString().slice(0, 10);
  const windowEnd = addDaysIso(windowStart, 56);
  const events: UpcomingMaturityEvent[] = [];

  for (const b of FALLBACK_UNEXPIRED_BILLS) {
    let effMat = b.maturityDate;
    if (b.daysToMaturity && b.daysToMaturity > 0) {
      const gap = isoDiffDays(b.auctionDate, b.maturityDate);
      if (Math.abs(gap - b.daysToMaturity) > 10) {
        effMat = addDaysIso(b.auctionDate, b.daysToMaturity + 1);
      }
    }
    if (effMat < windowStart || effMat > windowEnd) continue;
    const rateText = b.stopRate !== null ? ` @ ${b.stopRate.toFixed(2)}%` : '';
    events.push({
      id: `mat-${b.type.toLowerCase()}-${effMat}-${b.auctionDate}-${b.tenor}`,
      date: effMat,
      category: b.type,
      title: `${b.tenor} ${b.type} Maturity`,
      subtitle: `Issued ${formatCompactDateLabel(b.auctionDate)}, ${b.auctionDate.slice(0, 4)}${rateText} · CBN Official Allotment`,
      amountBn: round2(b.allottedBn),
      basis: 'confirmed',
    });
  }

  for (const spec of SPECIAL_OMO_BILLS) {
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

  const startYear = Number(windowStart.slice(0, 4));
  const endYear = Number(windowEnd.slice(0, 4));
  const candidateYears = startYear === endYear ? [startYear] : [startYear, endYear];

  for (const spec of ACTIVE_BONDS) {
    const secondMonth = spec.maturityMonth > 6 ? spec.maturityMonth - 6 : spec.maturityMonth + 6;
    const slug = spec.securityName.replace(/[^A-Z0-9]/gi, '').toUpperCase();
    for (const year of candidateYears) {
      if (year > spec.maturityYear) continue;
      for (const month of [spec.maturityMonth, secondMonth]) {
        if (year === spec.maturityYear && month > spec.maturityMonth) continue;
        const nominalIso = `${year}-${String(month).padStart(2, '0')}-${String(spec.maturityDay).padStart(2, '0')}`;
        const { settledIso, shifted } = adjustToNigeriaBusinessDay(nominalIso);
        if (settledIso < windowStart || settledIso > windowEnd) continue;
        const couponBn = round2((spec.outstandingBn * (spec.couponRatePct / 100)) / 2);
        const holidayNote = shifted
          ? ` (nominal ${formatCompactDateLabel(nominalIso)}, next business day)`
          : '';
        events.push({
          id: `coupon-${slug}-${settledIso}`,
          date: settledIso,
          category: 'COUPON',
          title: `${spec.securityName} Coupon`,
          subtitle: `Semi-annual interest on ${formatShortNairaFromBn(spec.outstandingBn)} outstanding${holidayNote}`,
          amountBn: couponBn,
          basis: 'scheduled',
        });
      }
    }
  }

  for (const spec of SOVEREIGN_NON_BOND_SPECS) {
    const secondMonth = spec.maturityMonth > 6 ? spec.maturityMonth - 6 : spec.maturityMonth + 6;
    const slug = spec.securityName.replace(/[^A-Z0-9]/gi, '').toUpperCase();
    for (const year of candidateYears) {
      if (year > spec.maturityYear) continue;
      for (const month of [spec.maturityMonth, secondMonth]) {
        if (year === spec.maturityYear && month > spec.maturityMonth) continue;
        const nominalIso = `${year}-${String(month).padStart(2, '0')}-${String(spec.maturityDay).padStart(2, '0')}`;
        const { settledIso, shifted } = adjustToNigeriaBusinessDay(nominalIso);
        if (settledIso < windowStart || settledIso > windowEnd) continue;
        const payoutBn = round2((spec.sizeBn * (spec.ratePct / 100)) / 2);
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
      }
    }
  }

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

  const marketEvents: UpcomingMarketEvent[] = [];
  const pushMarket = (ev: Omit<UpcomingMarketEvent, 'inMaturityWindow'>) => {
    if (ev.date < windowStart || ev.date > windowEnd) return;
    marketEvents.push({ ...ev, inMaturityWindow: true });
  };

  pushMarket({
    id: 'mkt-notice-ntb-2026-12-23',
    date: '2026-12-23',
    category: 'AUCTION',
    title: 'NTB Primary Auction',
    subtitle: '91-day (₦100B), 182-day (₦100B), and 364-day (₦800B) bills (settlement Dec 24, 2026)',
    metricLabel: '₦1.00T',
    basis: 'confirmed',
  });
  pushMarket({
    id: 'mkt-capimp-q3-2026',
    date: '2027-01-08',
    category: 'TRADE',
    title: 'Q3 2026 Capital Importation',
    subtitle: 'NBS Foreign Portfolio (FPI) & Direct Investment inflows report',
    metricLabel: 'NBS',
    basis: 'estimate',
  });
  pushMarket({
    id: 'mkt-inec-pres-2027-01-16',
    date: '2027-01-16',
    category: 'POLITICAL',
    title: 'Presidential & NASS Elections',
    subtitle: 'INEC 2027 General Elections · key FX & sovereign yield event',
    metricLabel: 'INEC',
    basis: 'confirmed',
  });
  pushMarket({
    id: 'mkt-inec-gov-2027-02-06',
    date: '2027-02-06',
    category: 'POLITICAL',
    title: 'Governorship & State Elections',
    subtitle: 'INEC Governorship & State Houses of Assembly elections',
    metricLabel: 'INEC',
    basis: 'confirmed',
  });
  pushMarket({
    id: 'mkt-mpc-309-2027-02-23',
    date: '2027-02-23',
    dateLabel: 'Feb 22–23',
    category: 'MPC',
    title: '309th CBN MPC Rate Decision',
    subtitle: 'Monetary Policy Rate, corridor & CRR review (confirmed in 308th communiqué)',
    metricLabel: 'MPR 23.00%',
    basis: 'confirmed',
  });

  const FIXED_HOLIDAY_NAMES = [
    { mmdd: '01-01', title: "New Year's Day", subtitle: 'Nigerian markets closed (FMDQ / CBN / NGX)' },
    { mmdd: '05-01', title: "Workers' Day", subtitle: 'Nigerian markets closed (FMDQ / CBN / NGX)' },
    { mmdd: '06-12', title: 'Democracy Day', subtitle: 'Nigerian markets closed (FMDQ / CBN / NGX)' },
    { mmdd: '10-01', title: 'Independence Day', subtitle: 'Nigerian markets closed (FMDQ / CBN / NGX)' },
    { mmdd: '12-25', title: 'Christmas Day', subtitle: 'Nigerian markets closed (FMDQ / CBN / NGX)' },
    { mmdd: '12-26', title: 'Boxing Day', subtitle: 'Nigerian markets closed (FMDQ / CBN / NGX)' },
  ];

  for (const { year, month } of monthsInWindow) {
    const monthLabel = formatMonthYearShort(year, month);
    const ymKey = `${year}-${String(month).padStart(2, '0')}`;
    const lastDayOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const prev = month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
    const prevMonthLabel = formatMonthYearShort(prev.year, prev.month);

    const pushInflow = (iso: string, item: Omit<UpcomingMaturityEvent, 'date'>) => {
      const { settledIso } = adjustToNigeriaBusinessDay(iso);
      if (settledIso >= windowStart && settledIso <= windowEnd) {
        events.push({ ...item, date: settledIso });
      }
    };

    pushInflow(`${ymKey}-16`, {
      id: `fgnsb-${ymKey}`,
      category: 'FGNSB',
      title: `${monthLabel} FGN Savings Bond Maturities & Coupons (Est.)`,
      subtitle: 'Monthly DMO retail 2-yr & 3-yr principal redemptions plus quarterly coupon payouts via CSCS',
      amountBn: 18,
      amountRangeLabel: '₦12B–₦25B',
      basis: 'estimate',
    });
    pushInflow(`${ymKey}-18`, {
      id: `cp-mid-${ymKey}`,
      category: 'CP',
      title: `${monthLabel} Corporate CP & State Bond Maturities (Est.)`,
      subtitle: 'Estimated FMDQ commercial paper redemptions & corporate/sub-national coupon settlements',
      amountBn: 160,
      amountRangeLabel: '₦100B–₦250B',
      basis: 'estimate',
    });
    const isDec2026 = year === 2026 && month === 12;
    pushInflow(`${ymKey}-${month === 12 ? '22' : '24'}`, {
      id: `faac-${ymKey}`,
      category: 'FAAC',
      title: `${monthLabel} FAAC Allocation (Est.)`,
      subtitle: isDec2026
        ? 'Est. net bank liquidity credit from confirmed ₦2.32T Dec FAAC (States + LGAs + 13% Derivation)'
        : 'Est. net banking-system credit (States, LGAs & 13% Derivation share, excl. FGN TSA)',
      amountBn: isDec2026 ? 1200 : 1150,
      amountRangeLabel: isDec2026 ? '₦1.10T–₦1.35T' : '₦1.00T–₦1.35T',
      basis: 'estimate',
    });
    pushInflow(`${ymKey}-${month === 12 ? '23' : '26'}`, {
      id: `tsa-payroll-${ymKey}`,
      category: 'TSA',
      title: `${monthLabel} FGN Payroll, Pension & Overhead Releases (Est.)`,
      subtitle: 'Monthly federal salary, pension & MDA overhead outflows from CBN TSA into commercial banks',
      amountBn: month === 12 ? 450 : 400,
      amountRangeLabel: month === 12 ? '₦350B–₦550B' : '₦300B–₦500B',
      basis: 'estimate',
    });
    const crrEndDay = month === 12 ? 30 : Math.min(29, lastDayOfMonth - 1);
    pushInflow(`${ymKey}-${String(crrEndDay).padStart(2, '0')}`, {
      id: `crr-eom-${ymKey}`,
      category: 'CRR',
      title: month === 12 ? 'Year-End CBN CRR Refund / Credit (Est.)' : `${monthLabel} CRR Reconciliation Credit (Est.)`,
      subtitle: 'Discretionary CBN excess-CRR refund / maintenance adjustment window (subject to FX & liquidity stance)',
      amountBn: month === 12 ? 400 : 350,
      amountRangeLabel: month === 12 ? '₦250B–₦600B' : '₦200B–₦500B',
      basis: 'estimate',
    });
    pushInflow(`${ymKey}-15`, {
      id: `crr-mid-${ymKey}`,
      category: 'CRR',
      title: `${monthLabel} Mid-Month CRR Credit Window (Est.)`,
      subtitle: 'Estimated CBN CRR compliance adjustment / refund release window (45% DMB / 75% public-sector CRR)',
      amountBn: 300,
      amountRangeLabel: '₦150B–₦450B',
      basis: 'estimate',
    });
    pushInflow(`${ymKey}-04`, {
      id: `tsa-cap-${ymKey}`,
      category: 'TSA',
      title: `${monthLabel} MDA Capital & Contractor Warrant Releases (Est.)`,
      subtitle: 'Early-month federal capital budget & contractor disbursements from TSA into banking system',
      amountBn: 250,
      amountRangeLabel: '₦150B–₦400B',
      basis: 'estimate',
    });
    pushInflow(`${ymKey}-05`, {
      id: `swap-${ymKey}`,
      category: 'SWAP',
      title: `${monthLabel} CBN FX Swap & Repo / SDF Reflows (Est.)`,
      subtitle: 'Maturing naira-leg bank FX swaps, reverse repo roll-offs & Standing Deposit Facility interest credits',
      amountBn: 200,
      amountRangeLabel: '₦100B–₦350B',
      basis: 'estimate',
    });

    // Monthly & quarterly Nigerian market events
    pushMarket({
      id: `mkt-stanbic-pmi-${ymKey}`,
      date: adjustToNigeriaBusinessDay(`${ymKey}-01`).settledIso,
      category: 'PMI',
      title: `${prevMonthLabel} Stanbic IBTC PMI`,
      subtitle: 'S&P Global Nigeria private-sector PMI release (09:45 WAT)',
      metricLabel: '09:45 WAT',
      basis: 'scheduled',
    });
    const isDec2026Cpi = prev.year === 2026 && prev.month === 12;
    pushMarket({
      id: `mkt-cpi-${prev.year}-${String(prev.month).padStart(2, '0')}`,
      date: adjustToNigeriaBusinessDay(`${ymKey}-15`).settledIso,
      category: 'CPI',
      title: `${prevMonthLabel} Inflation (CPI)`,
      subtitle: isDec2026Cpi
        ? 'NBS Headline, Food (17.94%) & Core (11.49%) CPI release'
        : 'NBS monthly Headline, Food & Core inflation release',
      metricLabel: isDec2026Cpi ? 'Prev 13.92%' : 'NBS CPI',
      basis: 'estimate',
    });
    const cbnPmiDay = month === 12 ? 30 : Math.min(29, lastDayOfMonth);
    pushMarket({
      id: `mkt-cbn-pmi-${ymKey}`,
      date: adjustToNigeriaBusinessDay(`${ymKey}-${String(cbnPmiDay).padStart(2, '0')}`).settledIso,
      category: 'PMI',
      title: `${monthLabel} CBN PMI & Money Stats`,
      subtitle: 'CBN Composite PMI, broad money (M3) & private-sector credit',
      metricLabel: 'CBN',
      basis: 'estimate',
    });
    if (month === 2 || month === 5 || month === 8 || month === 11) {
      const gdpDay = month === 2 ? 26 : month === 5 ? 26 : month === 8 ? 27 : 28;
      const qLabel = month === 2 ? `Q4 & FY ${year - 1}` : month === 5 ? `Q1 ${year}` : month === 8 ? `Q2 ${year}` : `Q3 ${year}`;
      pushMarket({
        id: `mkt-gdp-${ymKey}`,
        date: adjustToNigeriaBusinessDay(`${ymKey}-${String(gdpDay).padStart(2, '0')}`).settledIso,
        category: 'GDP',
        title: `${qLabel} Real GDP Report`,
        subtitle: 'NBS quarterly oil & non-oil real GDP growth report',
        metricLabel: year === 2027 && month === 2 ? 'Prev +4.99%' : 'NBS GDP',
        basis: 'estimate',
      });
    }
    if (month === 3 || month === 6 || month === 9 || month === 12) {
      const nextQLabel = month === 12 ? `Q1 ${year + 1}` : month === 3 ? `Q2 ${year}` : month === 6 ? `Q3 ${year}` : `Q4 ${year}`;
      pushMarket({
        id: `mkt-cal-${ymKey}`,
        date: adjustToNigeriaBusinessDay(`${ymKey}-${month === 12 ? '31' : '30'}`).settledIso,
        category: 'AUCTION',
        title: `${nextQLabel} NTB & Bond Calendars`,
        subtitle: `Expected CBN NTB Issue Programme & DMO ${nextQLabel} Bond calendar`,
        metricLabel: 'CBN / DMO',
        basis: 'estimate',
      });
    }
    for (const h of FIXED_HOLIDAY_NAMES) {
      if (Number(h.mmdd.slice(0, 2)) !== month) continue;
      const rawIso = `${year}-${h.mmdd}`;
      const [hy, hm, hd] = rawIso.split('-').map(Number);
      const dow = new Date(Date.UTC(hy, hm - 1, hd)).getUTCDay();
      if (dow === 6 || dow === 0) {
        const observedIso = addDaysIso(rawIso, dow === 6 ? 2 : 1);
        pushMarket({
          id: `mkt-hol-${observedIso}`,
          date: observedIso,
          category: 'HOLIDAY',
          title: `${h.title} (Observed)`,
          subtitle: h.subtitle,
          metricLabel: 'Mkts Closed',
          basis: 'scheduled',
        });
      } else {
        pushMarket({
          id: `mkt-hol-${rawIso}`,
          date: rawIso,
          category: 'HOLIDAY',
          title: h.title,
          subtitle: h.subtitle,
          metricLabel: 'Mkts Closed',
          basis: 'scheduled',
        });
      }
    }
  }

  events.sort((a, b) => a.date.localeCompare(b.date) || b.amountBn - a.amountBn);
  marketEvents.sort((a, b) => a.date.localeCompare(b.date));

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
      confirmedBn: round2(inWeek.filter((e) => e.basis !== 'estimate').reduce((s, e) => s + e.amountBn, 0)),
      estimatedBn: round2(inWeek.filter((e) => e.basis === 'estimate').reduce((s, e) => s + e.amountBn, 0)),
      eventCount: inWeek.length,
    };
  });

  return {
    fetchedAt: new Date().toISOString(),
    windowStart,
    windowEnd,
    totals,
    weeks,
    events,
    marketEvents,
  };
}
