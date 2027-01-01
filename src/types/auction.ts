export type InstrumentType = 'NTB' | 'OMO' | 'BOND';

export type ActiveTab =
  | InstrumentType
  | 'BOND_OUTLOOK'
  | 'BILLS_OUTLOOK'
  | 'NTB_CALENDAR'
  | 'BOND_CALENDAR'
  | 'MATURITIES'
  | 'BILLS_SECONDARY'
  | 'BONDS_SECONDARY'
  | 'EUROBONDS_SECONDARY'
  | 'FX';

export type PeriodFilter = 'ALL' | 'Q4_2026' | 'Q3_2026' | 'H1_2026' | '2025' | '2024';

export type ViewMode = 'feed' | 'table';

export interface AuctionTranche {
  /** Short tenor label, e.g. "91-Day", "168-Day", "10-Year" */
  tenor: string;
  /** Full instrument name for FGN Bonds, e.g. "22.60% FGN JAN 2035" */
  securityName?: string;
  /** Whether a bond is a New Issue or Re-opening */
  issueType?: 'New Issue' | 'Re-opening';
  /** Maturity date in ISO format (YYYY-MM-DD) */
  maturityDate: string;
  /** Days to maturity for discount bills (NTB / OMO) */
  daysToMaturity?: number;
  /** Amount offered in NGN Billions */
  offeredBn: number;
  /** Total subscriptions / bids received in NGN Billions (null while pending) */
  subscribedBn: number | null;
  /** Competitive allotment in NGN Billions (null while pending) */
  allottedBn: number | null;
  /** Optional non-competitive allotment in NGN Billions (common in FGN Bonds) */
  nonCompetitiveBn?: number;
  /** Clearing stop rate (NTB/OMO) or marginal rate (FGN Bond) as percentage (null while pending) */
  stopRate: number | null;
  /** Basis points change compared to prior auction of comparable tenor (null if new/unmatched/pending) */
  rateChangeBps: number | null;
  /** True effective yield for discount bills, or original coupon rate for FGN Bonds (null while pending) */
  secondaryRate: number | null;
  /** Label for secondaryRate: "True Yield" for bills, "Coupon" for bonds */
  secondaryRateLabel: 'True Yield' | 'Coupon';
  /** Current total cumulative issuance (amount outstanding) in NGN Billions for FGN Bonds */
  totalIssuanceBn?: number | null;
  /** Bid range string, e.g. "15.70% – 16.99%" */
  bidRange?: string;
}

export interface AuctionRecord {
  id: string;
  type: InstrumentType;
  /** Whether clearing results have been published or are awaiting CBN/DMO release */
  status?: 'published' | 'pending';
  /** ISO date string YYYY-MM-DD (used for strict reverse-chronological sorting) */
  auctionDate: string;
  /** ISO settlement date string YYYY-MM-DD */
  settlementDate: string;
  /** Issuing / conducting authority */
  issuer: 'CBN / DMO' | 'CBN' | 'DMO';
  /** Concise headline summary of the auction context */
  summary: string;
  /** Monetary Policy Rate (MPR) in effect at time of auction */
  mprAtAuction: number;
  /** Primary market source reference */
  sourceLabel: string;
  /** Individual tenor / bond tranches offered in this auction */
  tranches: AuctionTranche[];
}

export type CalendarRowStatus = 'completed' | 'awaiting_result' | 'upcoming';

export interface NtbCalendarRow {
  auctionDate: string;
  settlementDate: string;
  offer91Bn: number;
  offer182Bn: number;
  offer364Bn: number;
  totalOfferBn: number;
  maturingTotalBn: number | null;
  actualAllottedBn: number | null;
  actualSubscribedBn: number | null;
  stopRate91: number | null;
  stopRate182: number | null;
  stopRate364: number | null;
  status: CalendarRowStatus;
  revisedAddition?: boolean;
  note?: string;
}

export interface NtbQuarterCalendar {
  quarterKey: string;
  label: string;
  isRevised: boolean;
  sourceLabel: string;
  sourceUrl?: string;
  note?: string;
  totalOffer91Bn: number;
  totalOffer182Bn: number;
  totalOffer364Bn: number;
  totalOfferBn: number;
  totalMaturingBn: number | null;
  totalAllottedBn: number;
  rows: NtbCalendarRow[];
}

export interface BondCalendarTranche {
  securityName: string;
  offeredBn: number;
  issueType?: 'New Issue' | 'Re-opening';
  marginalRate?: number | null;
  allottedBn?: number | null;
}

export interface BondCalendarRow {
  auctionDate: string;
  settlementDate: string;
  tranches: BondCalendarTranche[];
  totalOfferBn: number;
  actualAllottedBn: number | null;
  actualSubscribedBn: number | null;
  marginalRateRange: string | null;
  status: CalendarRowStatus;
  revised?: boolean;
  sourceTitle?: string;
}

export interface BondQuarterCalendar {
  quarterKey: string;
  label: string;
  isRevised: boolean;
  sourceLabel: string;
  sourceUrls: Array<{ title: string; uri: string }>;
  note?: string;
  totalOfferBn: number;
  totalAllottedBn: number;
  rows: BondCalendarRow[];
}

export interface CalendarsApiResponse {
  fetchedAt: string;
  ntbQuarters: NtbQuarterCalendar[];
  bondQuarters: BondQuarterCalendar[];
}

export type MaturityCategory =
  | 'NTB'
  | 'OMO'
  | 'COUPON'
  | 'SUKUK'
  | 'GREEN'
  | 'FGNSB'
  | 'FAAC'
  | 'TSA'
  | 'CRR'
  | 'CP'
  | 'SWAP';

export type MaturityBasis = 'confirmed' | 'scheduled' | 'estimate';

export interface UpcomingMaturityEvent {
  id: string;
  date: string;
  category: MaturityCategory;
  title: string;
  subtitle: string;
  amountBn: number;
  amountRangeLabel?: string;
  basis: MaturityBasis;
}

export interface WeeklyMaturityBucket {
  weekIndex: number;
  label: string;
  startDate: string;
  endDate: string;
  totalBn: number;
  confirmedBn: number;
  estimatedBn: number;
  eventCount: number;
}

export type MarketEventCategory =
  | 'CPI'
  | 'GDP'
  | 'MPC'
  | 'PMI'
  | 'TRADE'
  | 'AUCTION'
  | 'POLITICAL'
  | 'HOLIDAY';

export interface UpcomingMarketEvent {
  id: string;
  date: string;
  dateLabel?: string;
  category: MarketEventCategory;
  title: string;
  subtitle: string;
  metricLabel?: string;
  basis: MaturityBasis;
  inMaturityWindow: boolean;
}

export interface MaturitiesApiResponse {
  fetchedAt: string;
  windowStart: string;
  windowEnd: string;
  totals: {
    allBn: number;
    ntbBn: number;
    omoBn: number;
    couponBn: number;
    faacBn: number;
    crrBn: number;
    confirmedBn: number;
    estimatedBn: number;
  };
  weeks: WeeklyMaturityBucket[];
  events: UpcomingMaturityEvent[];
  marketEvents: UpcomingMarketEvent[];
}

export interface SecondaryBillQuote {
  id: string;
  security: string;
  type: 'NTB' | 'OMO';
  maturityDate: string;
  daysToMaturity: number;
  bidDiscount: number;
  offerDiscount: number;
  closingDiscount: number;
  closingYield: number;
  changeBps: number | null;
  outstandingBn: number | null;
  tradedVolumeBn: number | null;
  tradedRatePct: number | null;
  quoteSource: 'FMDQ' | 'Curve';
  isSpecialOmo?: boolean;
  asOfDate: string;
}

export interface SecondaryBondQuote {
  id: string;
  security: string;
  issuerType: 'Sovereign' | 'Corporate' | 'State';
  couponRate: number;
  maturityDate: string;
  yearsToMaturity: number;
  bidYield: number;
  offerYield: number;
  closingYield: number;
  closingPrice: number;
  changeBps: number | null;
  outstandingBn: number | null;
  tradedVolumeBn: number | null;
  tradedRatePct: number | null;
  quoteSource: 'FMDQ' | 'Curve';
  asOfDate: string;
}

export interface SecondaryMarketTurnover {
  businessDays: number | null;
  ntbYtdBn: number | null;
  ntbAvgDailyBn: number | null;
  omoYtdBn: number | null;
  omoAvgDailyBn: number | null;
  bondsYtdBn: number | null;
  bondsAvgDailyBn: number | null;
  sukukYtdBn: number | null;
}

export interface SecondaryMarketApiResponse {
  fetchedAt: string;
  asOfDate: string;
  liveFmdqConnected: boolean;
  moneyMarket: {
    overnightPct: number | null;
    oprPct: number | null;
  };
  turnover: SecondaryMarketTurnover;
  bills: SecondaryBillQuote[];
  bonds: SecondaryBondQuote[];
}

export interface FxRateQuote {
  bid: number;
  offer: number;
  mid: number;
  spread: number;
  asOfDate: string;
  changeNaira: number | null;
  changePct: number | null;
  sourceLabel: string;
}

export interface FxHistoryRow {
  date: string;
  bid: number;
  mid: number;
  offer: number;
  changeNaira: number | null;
  changePct: number | null;
}

export interface FxIntradayQuote {
  rate: number;
  dayLow: number | null;
  dayHigh: number | null;
  previousClose: number | null;
  changeNaira: number | null;
  changePct: number | null;
  updatedAt: string;
  sourceLabel: string;
}

export interface FxApiResponse {
  fetchedAt: string;
  liveCbnConnected: boolean;
  liveParallelConnected: boolean;
  liveIntradayConnected?: boolean;
  intraday?: FxIntradayQuote | null;
  official: FxRateQuote;
  parallel: FxRateQuote;
  premium: {
    bidGapNaira: number;
    offerGapNaira: number;
    midGapNaira: number;
    midGapPct: number;
  };
  history: FxHistoryRow[];
}

export type EurobondIssuerCategory =
  | 'Sovereign'
  | 'Corporate'
  | 'Bank'
  | 'Quasi-Sovereign'
  | 'Supranational'
  | 'Domestic USD';

export interface EurobondQuote {
  id: string;
  isin: string;
  onvistaId: string | null;
  name: string;
  country: string;
  issuer: string;
  issuerType: EurobondIssuerCategory;
  currency: 'USD' | 'EUR';
  couponRate: number;
  maturityDate: string;
  yearsToMaturity: number;
  walYears: number | null;
  amountOutstandingMn: number | null;
  bidPrice: number;
  askPrice: number;
  midPrice: number;
  lastPrice: number | null;
  bidYield: number | null;
  askYield: number | null;
  midYield: number | null;
  spreadBps: number | null;
  spreadBenchmark: string | null;
  changePrice: number | null;
  prevClose: number | null;
  priceDate: string;
  priceTime: string;
  exchangeName: string;
  quoteSource: 'Live Exchange' | 'OTC Composite';
  distressed: boolean;
}

export interface EurobondMarketApiResponse {
  fetchedAt: string;
  asOfDate: string;
  liveConnected: boolean;
  streamingVenueCount: number;
  bonds: EurobondQuote[];
}

