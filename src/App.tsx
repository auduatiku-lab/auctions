import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AUCTION_RESULTS } from './data/auctions';
import { applyDynamicBondTotalIssuance } from './data/bondIssuance';
import { Header } from './components/Header';
import { AuctionFeedCard } from './components/AuctionFeedCard';
import { BillsAuctionOutlookNote } from './components/BillsAuctionOutlookNote';
import { BillsSecondaryMarketView } from './components/BillsSecondaryMarketView';
import { BondAuctionOutlookNote } from './components/BondAuctionOutlookNote';
import { BondsSecondaryMarketView } from './components/BondsSecondaryMarketView';
import { EurobondsSecondaryMarketView } from './components/EurobondsSecondaryMarketView';
import { FxMarketView } from './components/FxMarketView';
import { QuarterlyBondCalendarView } from './components/QuarterlyBondCalendarView';
import { QuarterlyNtbCalendarView } from './components/QuarterlyNtbCalendarView';
import { RateTrendsChart } from './components/RateTrendsChart';
import { UpcomingMaturitiesView } from './components/UpcomingMaturitiesView';
import type {
  ActiveTab,
  AuctionRecord,
  AuctionTranche,
  CalendarsApiResponse,
  EurobondMarketApiResponse,
  FxApiResponse,
  InstrumentType,
  MaturitiesApiResponse,
  SecondaryMarketApiResponse,
} from './types/auction';
import {
  formatDate,
  formatMonthYear,
  isPendingAuction,
} from './utils/formatters';
import {
  getFallbackCalendars,
  getFallbackMaturities,
  getFallbackNextAuction,
  getFallbackSecondaryMarket,
} from './utils/fallbackData';
import {
  fetchLiveFxFromBrowser,
  getBestOfflineFxSnapshot,
  getInitialFxSnapshot,
  saveCachedFxSnapshot,
} from './utils/liveFxClient';
import {
  getInitialEurobondsSnapshot,
  saveCachedEurobondsSnapshot,
  streamOnvistaTicksFromBrowser,
} from './utils/liveEurobondClient';

const STORAGE_KEY = 'naira_auctions_user_updates_v1';
const PAGE_SIZE = 20;

function isInstrumentTab(tab: ActiveTab): tab is InstrumentType {
  return tab === 'NTB' || tab === 'OMO' || tab === 'BOND';
}

function loadSavedUpdates(): Record<string, AuctionTranche[]> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, AuctionTranche[]>;
  } catch {
    return {};
  }
}

interface LiveApiResponse {
  fetchedAt: string;
  liveCbnConnected: boolean;
  auctions: AuctionRecord[];
}

interface NextAuctionEntry {
  instrument: InstrumentType | null;
  available: boolean;
  auctionDate: string | null;
  totalOffer: string | null;
  offerSummary: string | null;
}

interface NextAuctionApiResponse {
  status: 'searching' | 'ready' | 'error';
  checkedAt: string | null;
  error: string | null;
  byType: Record<'ALL' | InstrumentType, NextAuctionEntry>;
}

const INSTRUMENT_LABEL: Record<InstrumentType, string> = {
  NTB: 'NTB',
  OMO: 'OMO',
  BOND: 'FGN Bond',
};

function formatWeekdayDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  if (!year || !month || !day) return isoDate;
  const date = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export default function App() {
  const [baseAuctions, setBaseAuctions] = useState<AuctionRecord[]>(AUCTION_RESULTS);
  const [nextAuctionData, setNextAuctionData] = useState<NextAuctionApiResponse | null>(() =>
    getFallbackNextAuction()
  );
  const [isCheckingNext, setIsCheckingNext] = useState(false);
  const [calendarsData, setCalendarsData] = useState<CalendarsApiResponse | null>(() =>
    getFallbackCalendars()
  );
  const [isLoadingCalendars, setIsLoadingCalendars] = useState(false);
  const [isRefreshingCalendars, setIsRefreshingCalendars] = useState(false);
  const [maturitiesData, setMaturitiesData] = useState<MaturitiesApiResponse | null>(() =>
    getFallbackMaturities()
  );
  const [isLoadingMaturities, setIsLoadingMaturities] = useState(false);
  const [secondaryData, setSecondaryData] = useState<SecondaryMarketApiResponse | null>(() =>
    getFallbackSecondaryMarket()
  );
  const [isLoadingSecondary, setIsLoadingSecondary] = useState(false);
  const [eurobondsData, setEurobondsData] = useState<EurobondMarketApiResponse>(() =>
    getInitialEurobondsSnapshot()
  );
  const [isLoadingEurobonds, setIsLoadingEurobonds] = useState(false);
  const [eurobondTickDirections, setEurobondTickDirections] = useState<
    Record<string, 'up' | 'down'>
  >({});
  const [eurobondLastTickAt, setEurobondLastTickAt] = useState<string | null>(null);
  const visibleEurobondIsinsRef = useRef<string[]>([]);
  const eurobondsDataRef = useRef<EurobondMarketApiResponse>(eurobondsData);
  const tickClearTimerRef = useRef<number | null>(null);
  const [fxData, setFxData] = useState<FxApiResponse | null>(() => getInitialFxSnapshot());
  const [isLoadingFx, setIsLoadingFx] = useState(() => getInitialFxSnapshot() === null);
  const [activeType, setActiveType] = useState<ActiveTab>('MATURITIES');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [savedUpdates, setSavedUpdates] = useState<Record<string, AuctionTranche[]>>(
    () => loadSavedUpdates()
  );

  const parseJsonResponse = async <T,>(res: Response): Promise<T> => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      throw new Error('Non-JSON response');
    }
    return (await res.json()) as T;
  };

  const fetchCalendars = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) {
      setIsRefreshingCalendars(true);
    }
    try {
      const res = await fetch(`/api/calendars${forceRefresh ? '?refresh=true' : ''}`, {
        cache: 'no-store',
      });
      const data = await parseJsonResponse<CalendarsApiResponse>(res);
      if (Array.isArray(data.ntbQuarters) && data.ntbQuarters.length > 0) {
        setCalendarsData(data);
      }
    } catch {
      // Retain verified fallback or last-known calendar data when backend is unavailable
    } finally {
      setIsLoadingCalendars(false);
      setIsRefreshingCalendars(false);
    }
  }, []);

  const fetchNextAuction = useCallback(async (forceRefresh = false) => {
    try {
      const res = await fetch(`/api/next-auction${forceRefresh ? '?refresh=true' : ''}`, {
        cache: 'no-store',
      });
      const data = await parseJsonResponse<NextAuctionApiResponse>(res);
      if (data.byType) {
        setNextAuctionData(data);
      }
    } catch {
      // Keep verified fallback or last-known schedule when backend is unavailable
    } finally {
      setIsCheckingNext(false);
    }
  }, []);

  const fetchLiveAuctions = useCallback(async (forceRefresh = false) => {
    try {
      const res = await fetch(`/api/auctions${forceRefresh ? '?refresh=true' : ''}`, {
        cache: 'no-store',
      });
      const data = await parseJsonResponse<LiveApiResponse>(res);
      if (Array.isArray(data.auctions) && data.auctions.length > 0) {
        setBaseAuctions(data.auctions);
      }
    } catch {
      // Keep current dataset on network error
    }
  }, []);

  const fetchMaturities = useCallback(async () => {
    try {
      const res = await fetch('/api/maturities', { cache: 'no-store' });
      const data = await parseJsonResponse<MaturitiesApiResponse>(res);
      if (Array.isArray(data.events)) {
        setMaturitiesData(data);
      }
    } catch {
      // Retain dynamic client-side fallback maturities dataset on error
    } finally {
      setIsLoadingMaturities(false);
    }
  }, []);

  const fetchSecondaryMarket = useCallback(async () => {
    try {
      const res = await fetch('/api/secondary-market', { cache: 'no-store' });
      const data = await parseJsonResponse<SecondaryMarketApiResponse>(res);
      if (Array.isArray(data.bills) && data.bills.length > 0) {
        setSecondaryData(data);
      }
    } catch {
      // Retain verified secondary market quotes on error
    } finally {
      setIsLoadingSecondary(false);
    }
  }, []);

  useEffect(() => {
    eurobondsDataRef.current = eurobondsData;
  }, [eurobondsData]);

  const applyIncomingEurobondPayload = useCallback(
    (incoming: EurobondMarketApiResponse, explicitChanges?: Record<string, 'up' | 'down'>) => {
      const prev = eurobondsDataRef.current;
      const changes: Record<string, 'up' | 'down'> = explicitChanges ? { ...explicitChanges } : {};
      if (!explicitChanges && prev?.bonds?.length) {
        const prevMap = new Map(prev.bonds.map((b) => [b.isin, b.lastPrice ?? b.midPrice]));
        for (const nextBond of incoming.bonds) {
          const oldPx = prevMap.get(nextBond.isin);
          const newPx = nextBond.lastPrice ?? nextBond.midPrice;
          if (oldPx !== undefined && newPx !== oldPx) {
            changes[nextBond.isin] = newPx > oldPx ? 'up' : 'down';
          }
        }
      }

      saveCachedEurobondsSnapshot(incoming);
      setEurobondsData(incoming);
      setEurobondLastTickAt(new Date().toISOString());

      if (Object.keys(changes).length > 0) {
        setEurobondTickDirections(changes);
        if (tickClearTimerRef.current !== null) {
          window.clearTimeout(tickClearTimerRef.current);
        }
        tickClearTimerRef.current = window.setTimeout(() => {
          setEurobondTickDirections({});
          tickClearTimerRef.current = null;
        }, 1800);
      }
    },
    []
  );

  const streamBrowserEurobonds = useCallback(async () => {
    const current = eurobondsDataRef.current;
    const targets =
      visibleEurobondIsinsRef.current.length > 0
        ? visibleEurobondIsinsRef.current
        : current.bonds
            .filter((b) => b.onvistaId)
            .slice(0, 16)
            .map((b) => b.isin);
    try {
      const { updated, refreshedCount, changedIsins } = await streamOnvistaTicksFromBrowser(
        current,
        targets,
        16
      );
      if (refreshedCount > 0) {
        applyIncomingEurobondPayload(updated, changedIsins);
      }
    } catch {
      // Retain current live SSA Eurobond snapshot on transient network error
    }
  }, [applyIncomingEurobondPayload]);

  const fetchEurobonds = useCallback(async () => {
    try {
      const res = await fetch('/api/eurobonds', { cache: 'no-store' });
      const data = await parseJsonResponse<EurobondMarketApiResponse>(res);
      if (Array.isArray(data.bonds) && data.bonds.length > 0) {
        applyIncomingEurobondPayload(data);
        setIsLoadingEurobonds(false);
        return;
      }
    } catch {
      // Backend /api/eurobonds unavailable (e.g., static deployment): stream live Onvista exchange quotes directly in browser
    }
    await streamBrowserEurobonds();
    setIsLoadingEurobonds(false);
  }, [applyIncomingEurobondPayload, streamBrowserEurobonds]);

  const handleVisibleEurobondIsinsChange = useCallback((isins: string[]) => {
    visibleEurobondIsinsRef.current = isins;
  }, []);

  const fetchFx = useCallback(async () => {
    try {
      const res = await fetch('/api/fx', { cache: 'no-store' });
      const data = await parseJsonResponse<FxApiResponse>(res);
      if (data.official && data.parallel) {
        saveCachedFxSnapshot(data);
        setFxData(data);
        setIsLoadingFx(false);
        return;
      }
    } catch {
      // Backend /api/fx unavailable (e.g. static deployment): fetch live directly in browser
    }
    try {
      const browserLive = await fetchLiveFxFromBrowser();
      if (browserLive) {
        saveCachedFxSnapshot(browserLive);
        setFxData(browserLive);
        return;
      }
    } catch {
      // Fall back to best offline snapshot if live feeds fail
    } finally {
      setFxData((prev) => prev ?? getBestOfflineFxSnapshot());
      setIsLoadingFx(false);
    }
  }, []);

  useEffect(() => {
    void fetchLiveAuctions(false);
    void fetchNextAuction(false);
    void fetchCalendars(false);
    void fetchMaturities();
    void fetchSecondaryMarket();
    void fetchEurobonds();
    void fetchFx();
  }, [
    fetchLiveAuctions,
    fetchNextAuction,
    fetchCalendars,
    fetchMaturities,
    fetchSecondaryMarket,
    fetchEurobonds,
    fetchFx,
  ]);

  // Continuously poll for upcoming auction updates (faster when data is not yet available)
  const isSpecialTab = !isInstrumentTab(activeType);
  const scheduleInstrument: InstrumentType =
    activeType === 'BOND_OUTLOOK' ||
    activeType === 'BOND_CALENDAR' ||
    activeType === 'BONDS_SECONDARY' ||
    activeType === 'EUROBONDS_SECONDARY'
      ? 'BOND'
      : activeType === 'BILLS_OUTLOOK' ||
        activeType === 'NTB_CALENDAR' ||
        activeType === 'MATURITIES' ||
        activeType === 'BILLS_SECONDARY' ||
        activeType === 'FX'
      ? 'NTB'
      : activeType;
  const activeNextEntry = nextAuctionData?.byType[scheduleInstrument] ?? null;
  const activeHasNextInfo = Boolean(activeNextEntry?.available && activeNextEntry.auctionDate);

  const hasPendingAuction = useMemo(
    () => baseAuctions.some((a) => a.status === 'pending'),
    [baseAuctions]
  );

  useEffect(() => {
    const intervalMs = hasPendingAuction ? 2 * 60 * 1000 : 5 * 60 * 1000;
    const timer = window.setInterval(() => {
      void fetchLiveAuctions(false);
      void fetchCalendars(false);
      void fetchMaturities();
      void fetchSecondaryMarket();
      void fetchEurobonds();
      void fetchFx();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [
    hasPendingAuction,
    fetchLiveAuctions,
    fetchCalendars,
    fetchMaturities,
    fetchSecondaryMarket,
    fetchEurobonds,
    fetchFx,
  ]);

  // Stream live SSA Eurobond prices (SSE when backend is active, direct browser exchange streaming on static hosting)
  useEffect(() => {
    if (activeType !== 'EUROBONDS_SECONDARY') return;

    let closed = false;
    let fallbackTimer: number | null = null;
    let eventSource: EventSource | null = null;

    const startBrowserFallbackStreaming = () => {
      if (closed || fallbackTimer !== null) return;
      void streamBrowserEurobonds();
      fallbackTimer = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          void streamBrowserEurobonds();
        }
      }, 25 * 1000);
    };

    if (typeof window !== 'undefined' && typeof window.EventSource !== 'undefined') {
      try {
        eventSource = new EventSource('/api/eurobonds/stream');
        eventSource.addEventListener('quotes', (event) => {
          if (closed) return;
          try {
            const payload = JSON.parse((event as MessageEvent<string>).data) as EurobondMarketApiResponse;
            if (Array.isArray(payload.bonds) && payload.bonds.length > 0) {
              applyIncomingEurobondPayload(payload);
              setIsLoadingEurobonds(false);
            }
          } catch {
            // Ignore malformed SSE event
          }
        });
        eventSource.onerror = () => {
          eventSource?.close();
          eventSource = null;
          startBrowserFallbackStreaming();
        };
      } catch {
        startBrowserFallbackStreaming();
      }
    } else {
      startBrowserFallbackStreaming();
    }

    return () => {
      closed = true;
      eventSource?.close();
      if (fallbackTimer !== null) {
        window.clearInterval(fallbackTimer);
      }
    };
  }, [activeType, applyIncomingEurobondPayload, streamBrowserEurobonds]);

  // Stream live intraday USD/NGN updates every 60s while viewing the FX tab
  useEffect(() => {
    if (activeType !== 'FX') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchFx();
      }
    }, 60 * 1000);
    return () => window.clearInterval(timer);
  }, [activeType, fetchFx]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void fetchLiveAuctions(false);
        void fetchNextAuction(false);
        void fetchCalendars(false);
        void fetchMaturities();
        void fetchSecondaryMarket();
        void fetchEurobonds();
        void fetchFx();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [
    fetchLiveAuctions,
    fetchNextAuction,
    fetchCalendars,
    fetchMaturities,
    fetchSecondaryMarket,
    fetchEurobonds,
    fetchFx,
  ]);

  // Fast automatic retry when any core API payload failed during cold-start
  useEffect(() => {
    const needsRetry = !secondaryData || !maturitiesData || !calendarsData;
    if (!needsRetry) return;
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      if (!secondaryData) void fetchSecondaryMarket();
      if (!maturitiesData) void fetchMaturities();
      if (!calendarsData) void fetchCalendars(false);
      if (attempts >= 8) {
        window.clearInterval(timer);
      }
    }, 4500);
    return () => window.clearInterval(timer);
  }, [
    secondaryData,
    maturitiesData,
    calendarsData,
    fetchSecondaryMarket,
    fetchMaturities,
    fetchCalendars,
  ]);

  useEffect(() => {
    const intervalMs = activeHasNextInfo ? 5 * 60 * 1000 : 60 * 1000;
    const timer = window.setInterval(() => {
      void fetchNextAuction(false);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [activeHasNextInfo, fetchNextAuction]);

  // Reset pagination whenever active tab changes
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [activeType]);

  // Merge any locally recorded clearing results for pending auctions, recompute post-auction bond issuance, and sort newest-first
  const sortedAuctions = useMemo<AuctionRecord[]>(() => {
    const merged = baseAuctions.map((auction) => {
      const override = savedUpdates[auction.id];
      if (!override || auction.status === 'published') return auction;
      return {
        ...auction,
        status: 'published' as const,
        summary: `Primary Market Auction held ${formatDate(auction.auctionDate)} (settlement ${formatDate(auction.settlementDate)}). Clearing stop rates and allotments recorded locally.`,
        sourceLabel: 'User-entered CBN / DMO Result',
        tranches: override,
      };
    });

    return applyDynamicBondTotalIssuance(merged).sort((a, b) =>
      b.auctionDate.localeCompare(a.auctionDate)
    );
  }, [baseAuctions, savedUpdates]);

  const handleSaveResults = (auctionId: string, updatedTranches: AuctionTranche[]) => {
    setSavedUpdates((prev) => {
      const next = { ...prev, [auctionId]: updatedTranches };
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  const filteredAuctions = useMemo(() => {
    if (isSpecialTab) return [];
    return sortedAuctions.filter((auction) => auction.type === activeType);
  }, [sortedAuctions, activeType, isSpecialTab]);

  const visibleAuctions = useMemo(() => {
    return filteredAuctions.slice(0, visibleCount);
  }, [filteredAuctions, visibleCount]);

  // Group visible auctions by Month & Year while preserving newest-first order
  const groupedByMonth = useMemo(() => {
    const groups: Array<{ monthKey: string; monthLabel: string; items: AuctionRecord[] }> = [];
    for (const auction of visibleAuctions) {
      const monthKey = auction.auctionDate.slice(0, 7);
      const lastGroup = groups[groups.length - 1];
      if (lastGroup && lastGroup.monthKey === monthKey) {
        lastGroup.items.push(auction);
      } else {
        groups.push({
          monthKey,
          monthLabel: formatMonthYear(auction.auctionDate),
          items: [auction],
        });
      }
    }
    return groups;
  }, [visibleAuctions]);

  const latestOverallId = useMemo(
    () => (isSpecialTab ? undefined : sortedAuctions.find((a) => a.type === activeType)?.id),
    [sortedAuctions, activeType, isSpecialTab]
  );

  const handleSelectNavType = (type: ActiveTab) => {
    setActiveType(type);
    if (type === 'FX') {
      void fetchFx();
    } else if (type === 'EUROBONDS_SECONDARY') {
      void fetchEurobonds();
    } else if (type === 'BILLS_SECONDARY' || type === 'BONDS_SECONDARY') {
      void fetchSecondaryMarket();
    } else if (type === 'MATURITIES') {
      void fetchMaturities();
    } else if (type === 'NTB' || type === 'OMO' || type === 'BOND') {
      void fetchLiveAuctions(false);
      void fetchNextAuction(false);
    } else if (type === 'NTB_CALENDAR' || type === 'BOND_CALENDAR') {
      void fetchCalendars(false);
    } else if (type === 'BILLS_OUTLOOK' || type === 'BOND_OUTLOOK') {
      void fetchLiveAuctions(false);
      void fetchSecondaryMarket();
      void fetchNextAuction(false);
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    });
  };

  const handleJumpToAuction = (auctionId: string, type: InstrumentType) => {
    setActiveType(type);

    const typeAuctions = sortedAuctions.filter((a) => a.type === type);
    const targetIndex = typeAuctions.findIndex((a) => a.id === auctionId);
    if (targetIndex >= visibleCount) {
      setVisibleCount(targetIndex + 10);
    }

    setHighlightedId(auctionId);

    window.setTimeout(() => {
      const el = document.getElementById(`auction-${auctionId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 80);

    window.setTimeout(() => {
      setHighlightedId((prev) => (prev === auctionId ? null : prev));
    }, 2600);
  };

  const remainingCount = Math.max(0, filteredAuctions.length - visibleAuctions.length);

  return (
    <div id="top" className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A] overflow-x-clip">
      <Header
        activeType={activeType}
        onSelectType={handleSelectNavType}
      />

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-1.5 sm:px-4 pt-2.5 sm:pt-4 pb-10 sm:pb-12 space-y-5 sm:space-y-6">
        {/* Chronological Auction Feed Workspace */}
        <section id="auction-feed" className="space-y-5 scroll-mt-20">
          {/* Upcoming Auction Schedule Sentence (auto-searching & auto-updating) */}
          {activeType !== 'MATURITIES' &&
            activeType !== 'BILLS_SECONDARY' &&
            activeType !== 'BONDS_SECONDARY' &&
            activeType !== 'EUROBONDS_SECONDARY' &&
            activeType !== 'FX' && (
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 px-0.5 text-xs text-slate-600 leading-relaxed">
              <p className="tabular-nums">
                {!nextAuctionData && isCheckingNext ? (
                  <span>
                    Searching CBN and DMO schedules for the next{' '}
                    {INSTRUMENT_LABEL[scheduleInstrument]} auction and offer details...
                  </span>
                ) : activeNextEntry?.available && activeNextEntry.auctionDate ? (
                  <>
                    <span className="font-semibold text-slate-900">
                      Next {INSTRUMENT_LABEL[scheduleInstrument]} auction:
                    </span>{' '}
                    <span className="font-semibold text-slate-900">
                      {formatWeekdayDate(activeNextEntry.auctionDate)}
                    </span>
                    {activeNextEntry.totalOffer || activeNextEntry.offerSummary ? (
                      <>
                        {' — '}
                        {activeNextEntry.totalOffer && (
                          <>
                            <span className="font-semibold text-slate-900">
                              {activeNextEntry.totalOffer}
                            </span>{' '}
                            on offer
                            {activeNextEntry.offerSummary ? ' ' : '.'}
                          </>
                        )}
                        {activeNextEntry.offerSummary && (
                          <>
                            {activeNextEntry.totalOffer &&
                            !/^(across|in|for|of|covering|comprising|split)\b/i.test(
                              activeNextEntry.offerSummary
                            )
                              ? 'across '
                              : ''}
                            {activeNextEntry.offerSummary.replace(/\.$/, '')}.
                          </>
                        )}
                      </>
                    ) : (
                      ' — offer amount and tenors are not yet published; checking automatically for updates.'
                    )}
                  </>
                ) : nextAuctionData?.status === 'error' ? (
                  <span>
                    Upcoming {INSTRUMENT_LABEL[scheduleInstrument]} auction details could not be
                    retrieved right now — searching again automatically in the background.
                  </span>
                ) : (
                  <span>
                    Next {INSTRUMENT_LABEL[scheduleInstrument]} auction date and offer details are not
                    currently available — checking automatically and will update as soon as{' '}
                    {scheduleInstrument === 'OMO'
                      ? 'CBN announces a tender.'
                      : 'official offer details are published.'}
                  </span>
                )}
              </p>
            </div>
          )}

          {/* Dedicated Expectation, Calendar, Maturities & Secondary Market Tabs vs Chronological Auction Feed */}
          {activeType === 'BOND_OUTLOOK' ? (
            <BondAuctionOutlookNote
              auctions={sortedAuctions}
              secondaryData={secondaryData}
            />
          ) : activeType === 'BILLS_OUTLOOK' ? (
            <BillsAuctionOutlookNote
              auctions={sortedAuctions}
              secondaryData={secondaryData}
            />
          ) : activeType === 'NTB_CALENDAR' ? (
            <QuarterlyNtbCalendarView
              quarters={calendarsData?.ntbQuarters ?? []}
              isLoading={isLoadingCalendars}
              isRefreshing={isRefreshingCalendars}
              onRefresh={() => void fetchCalendars(true)}
            />
          ) : activeType === 'BOND_CALENDAR' ? (
            <QuarterlyBondCalendarView
              quarters={calendarsData?.bondQuarters ?? []}
              isLoading={isLoadingCalendars}
              isRefreshing={isRefreshingCalendars}
              onRefresh={() => void fetchCalendars(true)}
            />
          ) : activeType === 'MATURITIES' ? (
            <UpcomingMaturitiesView
              data={maturitiesData}
              isLoading={isLoadingMaturities}
            />
          ) : activeType === 'BILLS_SECONDARY' ? (
            <BillsSecondaryMarketView
              data={secondaryData}
              isLoading={isLoadingSecondary}
            />
          ) : activeType === 'BONDS_SECONDARY' ? (
            <BondsSecondaryMarketView
              data={secondaryData}
              isLoading={isLoadingSecondary}
            />
          ) : activeType === 'EUROBONDS_SECONDARY' ? (
            <EurobondsSecondaryMarketView
              data={eurobondsData}
              isLoading={isLoadingEurobonds}
              tickDirections={eurobondTickDirections}
              lastTickAt={eurobondLastTickAt}
              onVisibleIsinsChange={handleVisibleEurobondIsinsChange}
            />
          ) : activeType === 'FX' ? (
            <FxMarketView
              data={fxData}
              isLoading={isLoadingFx}
            />
          ) : filteredAuctions.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg px-6 py-14 text-center space-y-2">
              <h2 className="font-display text-base font-semibold text-slate-900">
                No auction results available
              </h2>
              <p className="text-sm text-slate-500 max-w-md mx-auto">
                Auction results for this instrument are currently unavailable.
              </p>
            </div>
          ) : (
            <div className="space-y-8">
              {groupedByMonth.map((group) => (
                <div key={group.monthKey} className="space-y-3.5">
                  {/* Quiet Chronological Month Divider */}
                  <div className="flex items-center gap-3">
                    <h2 className="font-display text-sm font-semibold text-slate-700 whitespace-nowrap shrink-0">
                      {group.monthLabel}
                    </h2>
                    <div className="h-px flex-1 bg-slate-200" aria-hidden="true" />
                    <span className="text-xs text-slate-400 font-mono tabular-nums whitespace-nowrap shrink-0">
                      {group.items.length}{' '}
                      {group.items.length === 1 ? 'session' : 'sessions'}
                    </span>
                  </div>

                  {/* Auction Cards (Newest at top) */}
                  <div className="space-y-3.5">
                    {group.items.map((auction) => {
                      const priorSameType = sortedAuctions.find(
                        (candidate) =>
                          candidate.type === auction.type &&
                          candidate.auctionDate < auction.auctionDate &&
                          !isPendingAuction(candidate)
                      );
                      return (
                        <AuctionFeedCard
                          key={auction.id}
                          auction={auction}
                          previousSameTypeAuction={priorSameType}
                          isLatestOverall={auction.id === latestOverallId}
                          isHighlighted={highlightedId === auction.id}
                          isUserUpdated={Boolean(savedUpdates[auction.id])}
                          onSaveResults={handleSaveResults}
                        />
                      );
                    })}
                  </div>
                </div>
              ))}

              {/* Load More Pagination Controls */}
              {remainingCount > 0 && (
                <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                    className="px-4 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Load {Math.min(PAGE_SIZE, remainingCount)} older auctions
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibleCount(filteredAuctions.length)}
                    className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Show all ({filteredAuctions.length})
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Historical Clearing Rate Trends Chart */}
        {!isSpecialTab && (
          <RateTrendsChart
            auctions={sortedAuctions}
            onSelectAuction={handleJumpToAuction}
          />
        )}
      </main>
    </div>
  );
}
