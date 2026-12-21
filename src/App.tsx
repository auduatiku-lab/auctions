import { useCallback, useEffect, useMemo, useState } from 'react';
import { AUCTION_RESULTS } from './data/auctions';
import { applyDynamicBondTotalIssuance } from './data/bondIssuance';
import { Header } from './components/Header';
import { AuctionFeedCard } from './components/AuctionFeedCard';
import { BillsAuctionOutlookNote } from './components/BillsAuctionOutlookNote';
import { BillsSecondaryMarketView } from './components/BillsSecondaryMarketView';
import { BondAuctionOutlookNote } from './components/BondAuctionOutlookNote';
import { BondsSecondaryMarketView } from './components/BondsSecondaryMarketView';
import { QuarterlyBondCalendarView } from './components/QuarterlyBondCalendarView';
import { QuarterlyNtbCalendarView } from './components/QuarterlyNtbCalendarView';
import { RateTrendsChart } from './components/RateTrendsChart';
import { UpcomingMaturitiesView } from './components/UpcomingMaturitiesView';
import type {
  ActiveTab,
  AuctionRecord,
  AuctionTranche,
  CalendarsApiResponse,
  InstrumentType,
  MaturitiesApiResponse,
  SecondaryMarketApiResponse,
} from './types/auction';
import {
  formatDate,
  formatMonthYear,
  isPendingAuction,
} from './utils/formatters';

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
  const [nextAuctionData, setNextAuctionData] = useState<NextAuctionApiResponse | null>(null);
  const [isCheckingNext, setIsCheckingNext] = useState(true);
  const [calendarsData, setCalendarsData] = useState<CalendarsApiResponse | null>(null);
  const [isLoadingCalendars, setIsLoadingCalendars] = useState(true);
  const [isRefreshingCalendars, setIsRefreshingCalendars] = useState(false);
  const [maturitiesData, setMaturitiesData] = useState<MaturitiesApiResponse | null>(null);
  const [isLoadingMaturities, setIsLoadingMaturities] = useState(true);
  const [secondaryData, setSecondaryData] = useState<SecondaryMarketApiResponse | null>(null);
  const [isLoadingSecondary, setIsLoadingSecondary] = useState(true);
  const [activeType, setActiveType] = useState<ActiveTab>('NTB');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [savedUpdates, setSavedUpdates] = useState<Record<string, AuctionTranche[]>>(
    () => loadSavedUpdates()
  );

  const fetchCalendars = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) {
      setIsRefreshingCalendars(true);
    } else {
      setIsLoadingCalendars(true);
    }
    try {
      const res = await fetch(`/api/calendars${forceRefresh ? '?refresh=true' : ''}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as CalendarsApiResponse;
      setCalendarsData(data);
    } catch {
      // Retain any existing calendar data on transient network error
    } finally {
      setIsLoadingCalendars(false);
      setIsRefreshingCalendars(false);
    }
  }, []);

  const fetchNextAuction = useCallback(async (forceRefresh = false) => {
    setIsCheckingNext(true);
    try {
      const res = await fetch(`/api/next-auction${forceRefresh ? '?refresh=true' : ''}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as NextAuctionApiResponse;
      setNextAuctionData(data);
    } catch {
      setNextAuctionData((prev) =>
        prev ?? {
          status: 'error',
          checkedAt: null,
          error: 'Network error while checking upcoming auction schedule.',
          byType: {
            ALL: { instrument: null, available: false, auctionDate: null, totalOffer: null, offerSummary: null },
            NTB: { instrument: 'NTB', available: false, auctionDate: null, totalOffer: null, offerSummary: null },
            OMO: { instrument: 'OMO', available: false, auctionDate: null, totalOffer: null, offerSummary: null },
            BOND: { instrument: 'BOND', available: false, auctionDate: null, totalOffer: null, offerSummary: null },
          },
        }
      );
    } finally {
      setIsCheckingNext(false);
    }
  }, []);

  const fetchLiveAuctions = useCallback(async (forceRefresh = false) => {
    try {
      const res = await fetch(`/api/auctions${forceRefresh ? '?refresh=true' : ''}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as LiveApiResponse;
      if (Array.isArray(data.auctions) && data.auctions.length > 0) {
        setBaseAuctions(data.auctions);
      }
    } catch {
      // Keep current dataset on network error
    }
  }, []);

  const fetchMaturities = useCallback(async () => {
    try {
      const res = await fetch('/api/maturities');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as MaturitiesApiResponse;
      setMaturitiesData(data);
    } catch {
      // Retain existing maturities dataset on transient network error
    } finally {
      setIsLoadingMaturities(false);
    }
  }, []);

  const fetchSecondaryMarket = useCallback(async () => {
    try {
      const res = await fetch('/api/secondary-market');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as SecondaryMarketApiResponse;
      setSecondaryData(data);
    } catch {
      // Retain existing secondary market quotes on transient network error
    } finally {
      setIsLoadingSecondary(false);
    }
  }, []);

  useEffect(() => {
    void fetchLiveAuctions(false);
    void fetchNextAuction(false);
    void fetchCalendars(false);
    void fetchMaturities();
    void fetchSecondaryMarket();
  }, [fetchLiveAuctions, fetchNextAuction, fetchCalendars, fetchMaturities, fetchSecondaryMarket]);

  // Continuously poll for upcoming auction updates (faster when data is not yet available)
  const isSpecialTab = !isInstrumentTab(activeType);
  const scheduleInstrument: InstrumentType =
    activeType === 'BOND_OUTLOOK' ||
    activeType === 'BOND_CALENDAR' ||
    activeType === 'BONDS_SECONDARY'
      ? 'BOND'
      : activeType === 'BILLS_OUTLOOK' ||
        activeType === 'NTB_CALENDAR' ||
        activeType === 'MATURITIES' ||
        activeType === 'BILLS_SECONDARY'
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
      void fetchMaturities();
      void fetchSecondaryMarket();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [hasPendingAuction, fetchLiveAuctions, fetchMaturities, fetchSecondaryMarket]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void fetchMaturities();
        void fetchSecondaryMarket();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [fetchMaturities, fetchSecondaryMarket]);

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
    const feedEl = document.getElementById('auction-feed');
    if (feedEl) {
      feedEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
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

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-2 sm:px-4 pt-4 pb-12 space-y-6">
        {/* Chronological Auction Feed Workspace */}
        <section id="auction-feed" className="space-y-5 scroll-mt-20">
          {/* Upcoming Auction Schedule Sentence (auto-searching & auto-updating) */}
          {activeType !== 'MATURITIES' &&
            activeType !== 'BILLS_SECONDARY' &&
            activeType !== 'BONDS_SECONDARY' && (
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
            <BondAuctionOutlookNote />
          ) : activeType === 'BILLS_OUTLOOK' ? (
            <BillsAuctionOutlookNote />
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

      {/* Quiet Institutional Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-[1280px] mx-auto px-3 sm:px-5 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500">
          <div>
            Live NTB &amp; OMO results fetched from the Central Bank of Nigeria (cbn.gov.ng) Government Securities API; FGN Bond results compiled from DMO Nigeria circulars.
          </div>
          <a
            href="#top"
            className="font-medium text-slate-700 hover:text-slate-950 whitespace-nowrap shrink-0"
          >
            Back to latest auction
          </a>
        </div>
      </footer>
    </div>
  );
}
