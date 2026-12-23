import type { AuctionRecord, SecondaryMarketApiResponse } from '../types/auction';
import { formatCompactNairaBn, formatDate } from '../utils/formatters';

interface BondAuctionOutlookNoteProps {
  auctions: AuctionRecord[];
  secondaryData: SecondaryMarketApiResponse | null;
}

interface BondForecastRow {
  security: string;
  subtitle: string;
  offer: string;
  novStop: string;
  secondary: string;
  expectedRange: string;
  baseCall: string;
  deltaBps: string;
  driver: string;
}

const BOND_FORECASTS: BondForecastRow[] = [
  {
    security: '21.00% FGN MAR 2028',
    subtitle: '4-Yr Re-opening · ~1.3y rem. · ₦771B float',
    offer: '₦700B',
    novStop: '16.89%',
    secondary: '16.84–17.00%',
    expectedRange: '17.15% – 17.50%',
    baseCall: '17.35%',
    deltaBps: '+46 bps',
    driver:
      'Heavy ₦700B size (nearly doubling outstanding float) competes directly with 364d NTB (17.75% / 21.57% TY) and 271d OMO (17.36% / 19.97% TY).',
  },
  {
    security: '19.30% FGN APR 2029',
    subtitle: '5-Yr Re-opening · ~2.3y rem. · ₦1.23T float',
    offer: '₦250B',
    novStop: '16.99%',
    secondary: '16.82–16.99%',
    expectedRange: '17.05% – 17.35%',
    baseCall: '17.20%',
    deltaBps: '+21 bps',
    driver:
      'Smallest tranche on offer with a rich 19.30% coupon buffers repricing, though short-end bill backup still lifts bid thresholds.',
  },
  {
    security: '17.945% FGN AUG 2030',
    subtitle: '5-Yr Re-opening · ~3.7y rem. · ₦930B float',
    offer: '₦750B',
    novStop: '16.99%',
    secondary: '16.90–17.05%',
    expectedRange: '17.15% – 17.45%',
    baseCall: '17.30%',
    deltaBps: '+31 bps',
    driver:
      'Largest line (37.5% of offer) and lowest coupon of the quartet; investors will require a concession unless DMO rations allotment.',
  },
  {
    security: '19.89% FGN MAY 2033',
    subtitle: '9-Yr Re-opening · ~6.4y rem. · ₦3.73T float',
    offer: '₦300B',
    novStop: '16.99%',
    secondary: '17.00–17.05%',
    expectedRange: '17.00% – 17.25%',
    baseCall: '17.12%',
    deltaBps: '+13 bps',
    driver:
      'Scarcity bid: only ₦300B offered vs ₦890B bids (₦677B sold) in Nov. PFA HTM demand caps yield expansion; prime candidate for over-allotment.',
  },
];

interface AnalysisPillar {
  title: string;
  body: string;
}

const ANALYSIS_PILLARS: AnalysisPillar[] = [
  {
    title: '01. System Liquidity, Maturities, CRR & FX Interventions',
    body: 'December brings Nigeria’s heaviest gross liquidity wave of 2026 (~₦17.68T projected), led by record ₦12.26T OMO maturities (~₦3.63T matured Dec 8 alone, briefly lifting system cash toward ₦7.87T), ~₦2.20T NTB maturities, ~₦638.9B FGN bond coupons (with Dec 16 quarterly coupon alignment), and ~₦2.4T FAAC inflows. Yet usable funding remains tight: after shrinking November liquidity 37.2% to ₦4.63T via ₦9.52T OMO sales, the CBN just mopped up ₦4.10T in 48 hours (Dec 9 NTB ₦1.85T; Dec 10 OMO ₦2.25T) and added an unscheduled ₦1.00T NTB auction on Wed, Dec 16 — colliding directly with FGN Bond settlement. Frequent 45% CRR maintenance debits (75% non-TSA public deposits) and CBN dollar interventions defending NFEM around ₦1,390–₦1,395/$1 (reserves easing from ~$54B in Nov to $52.6B–$52.8B) keep OPR pinned near ~20.00% and O/N at 20.12%–20.22%, right at the MPR − 300 bps corridor floor.',
  },
  {
    title: '02. Historical Bond Auctions & DMO Playbook',
    body: 'Across 2026, the DMO has alternated between opportunistic over-allotment and firm rate discipline. It front-loaded ₦1.54T in Jan (17.50%–17.62%), then rationed sales in Feb (₦524B on ₦2.70T bids to compress yields to 15.50%–15.74%) and Apr (₦277B sold vs ₦700B offer) before conceding 18.34%–18.40% peak rates in Jun–Jul and compressing back into 16.79%–16.99% post-September MPC easing. In November, on this exact same quartet, the DMO accepted ₦1.42T (heavily skewed to MAY 2033 at ₦677B) and capped marginal rates tightly at 16.89%–16.99% by rejecting upper-tail bids up to 18.00%. For Dec 14, fiscal pressure is intense (revised ₦66.46T budget, ~₦31T deficit, ₦20.29T debt service, Eurobond shifted toward Jan 2027), yet 72.5% of the ₦2.00T offer is packed into MAR 2028 (₦700B) and AUG 2030 (₦750B) while MAY 2033 is starved at ₦300B — signaling the DMO may tolerate a partial fill on the short/belly lines while over-allotting MAY 2033 to defend the low-17% handle.',
  },
  {
    title: '03. Inflation Trajectory, MPC Stance & Macro Backdrop',
    body: 'Headline inflation slowed for a fifth consecutive month to 14.06% in October (down from 14.63% in September; November CPI is due mid-December), with food inflation easing to 19.13% on harvest inflows and core inflation dropping to 10.78%. At ~17.1%–17.4% clearing yields, FGN bonds still deliver a healthy +300 to +340 bps positive real return over headline CPI (+630 bps over core). However, the 308th MPC (Nov 23–24) prudently held MPR steady at 23.00% (+50/-300 bps corridor, 45% DMB CRR) following September’s 350 bps cut, explicitly flagging festive demand, energy price volatility, and pre-election fiscal liquidity ahead of the January 16, 2027 general elections. With supplementary INEC (₦150.9B) and security spending front-loaded, investors are demanding a modest term and policy-pause premium rather than pricing further imminent rate cuts.',
  },
  {
    title: '04. Foreign Portfolio (FPI) Demand',
    body: 'Offshore appetite for duration in FGN bonds is muted heading into year-end. FPI desks are prioritizing short-dated CBN OMO bills — where the Dec 10 auction cleared at 18.32% (166-day, 20.01% true yield) and 17.36% (271-day, 19.97% true yield) — offering ~250–280 bps higher effective yield than 4–9 year bonds without multi-year duration or FX mark-to-market risk. Mild naira softening on NFEM (₦1,380/$1 early Dec toward ₦1,395/$1, with parallel rates above ₦1,450–₦1,510/$1), a ~$1.3B dip in external reserves from November highs, global year-end book-closing, and election event risk just four weeks away (Jan 16, 2027) have triggered selective offshore profit-taking and repatriation. Expect FPIs to remain largely sidelined on Monday’s bond auction.',
  },
  {
    title: '05. Local Pension Funds (PFAs) & Bank Bidding Interest',
    body: 'Domestic institutions will carry the auction. PenCom industry pension assets now exceed ₦32.5T, with 55%–56% (~₦17.9T) anchored in FGN securities (predominantly Hold-to-Maturity for predictable RSA coupon accruals). Armed with December coupon inflows (~₦639B) and monthly RSA contributions, PFAs are expected to concentrate aggressive bids on the scarce 19.89% FGN MAY 2033 (₦300B offer) and 19.30% FGN APR 2029 (₦250B offer), though competing ~19%–20% equity allocations and 21.57% true-yield 364-day NTBs give PFAs discipline to bid higher yields on the oversized 2028/2030 lines. Commercial banks face negative carry funding ~17% bonds at ~20.00% OPR, alongside 45% CRR debits and year-end balance-sheet ratios — limiting bank demand to statutory liquidity-ratio positioning and opportunistic short-dated bids.',
  },
  {
    title: '06. December Seasonality & Street Research Consensus',
    body: 'Mid-December is historically challenging for long duration in Nigeria: festive cash and import demand ("Detty December"), bank year-end liquidity window-dressing, and pre-election caution combine with a stacked primary calendar (₦2.00T bonds + ₦1.00T additional NTBs settling within 24 hours on Dec 16–17). Secondary FGN bond trading turned mildly bearish into Dec 11 (average benchmark ~16.64%, with MAR 2028 at 16.84%–17.00%, APR 2029 at 16.82%–16.99%, and MAY 2033 at 17.00%–17.05%) as portfolios rotated into 18%+ short-term bills. Across local fixed-income research desks (including CardinalStone, AIICO Capital, Cowry Asset, and primary dealer previews), consensus expects cautious, selective bidding and clearing rates anchored around the 17.00%–17.45% zone rather than breaking into 18%+, contingent on the DMO maintaining its November pricing ceiling.',
  },
];

export function BondAuctionOutlookNote({
  auctions,
  secondaryData,
}: BondAuctionOutlookNoteProps) {
  const latestBond = auctions.find((a) => a.type === 'BOND' && a.status === 'published') ?? null;
  const totalSub = latestBond
    ? latestBond.tranches.reduce((s, t) => s + (t.subscribedBn ?? 0), 0)
    : 0;
  const totalAllot = latestBond
    ? latestBond.tranches.reduce(
        (s, t) => s + (t.allottedBn ?? 0) + (t.nonCompetitiveBn ?? 0),
        0
      )
    : 0;

  return (
    <article
      aria-label="Pre-auction yield outlook for FGN Bond auctions"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      {/* Header Bar */}
      <div className="px-4 sm:px-5 py-3.5">
        <div className="space-y-0.5 min-w-0">
          <h2 className="font-display text-sm font-semibold text-slate-900">
            Pre-Auction Yield Outlook — Mon, Dec 14, 2026 FGN Bond Auction
          </h2>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 tabular-nums">
            <span>Prepared Dec 11, 2026</span>
            <span aria-hidden="true">·</span>
            <span>₦2.00T Offer (4 Re-openings)</span>
            <span aria-hidden="true">·</span>
            <span>Settlement Dec 16, 2026</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-slate-700">
              Expected Clearing Band: 17.00% – 17.50%
            </span>
          </div>
        </div>
      </div>

      {latestBond && latestBond.auctionDate >= '2026-12-14' && (
        <div className="px-4 sm:px-5 py-3 bg-blue-50/70 border-t border-blue-200/80 text-xs text-slate-800 leading-relaxed">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="font-semibold text-blue-900">
              Latest Live FGN Bond Clearing ({formatDate(latestBond.auctionDate)}):
            </span>
            <span className="font-mono text-[11px] text-slate-600 tabular-nums">
              Bids {formatCompactNairaBn(totalSub)} · Allotted {formatCompactNairaBn(totalAllot)}
              {secondaryData ? ` · FMDQ Close ${formatDate(secondaryData.asOfDate)}` : ''}
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums">
            {latestBond.tranches.map((t) => (
              <span key={`${t.tenor}-${t.securityName ?? ''}`}>
                <span className="font-sans font-semibold text-slate-700">
                  {t.securityName ?? t.tenor}:
                </span>{' '}
                <span className="font-bold text-slate-900">
                  {t.stopRate !== null ? `${t.stopRate.toFixed(2)}%` : '—'}
                </span>
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="border-t border-slate-200">
          {/* Executive Summary Strip */}
          <div className="px-4 sm:px-5 py-3.5 bg-slate-50/70 border-b border-slate-200 text-xs text-slate-700 leading-relaxed">
            <span className="font-semibold text-slate-900">Base-Case View:</span>{' '}
            Expect marginal clearing yields to reprice{' '}
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              +13 to +46 bps
            </span>{' '}
            above November’s flat 16.89%–16.99% levels, clearing in a{' '}
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              17.00%–17.50%
            </span>{' '}
            band with slight front-to-belly inversion (short/belly 2028 &amp; 2030 lines clearing
            wider than scarce 2033 paper). Wednesday’s +76 bps jump in the 364-day NTB stop rate to{' '}
            <span className="font-mono font-medium text-slate-900 tabular-nums">17.75%</span>{' '}
            (21.57% true yield), Thursday’s ₦2.25T OMO mop-up (~20.0% true yield), and an
            unscheduled ₦1.00T NTB auction settling right behind Monday’s bonds will push bidders
            higher — tempered by positive real yields (+300 bps vs 14.06% CPI), strong PFA HTM
            appetite for <span className="font-medium text-slate-900">MAY 2033</span>, and the
            DMO’s track record of capping aggressive upper-tail bids via partial allotments (
            <span className="font-mono font-medium text-slate-900 tabular-nums">
              ₦1.40T–₦1.80T
            </span>{' '}
            expected fill).
          </div>

          {/* Expected Clearing Yields Table */}
          <div className="px-2.5 sm:px-5 pt-4 pb-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2.5">
              <h3 className="text-xs font-semibold text-slate-900">
                Expected Marginal Clearing Rates by Security
              </h3>
              <span className="text-[11px] text-slate-500 tabular-nums">
                Comparison vs Nov 16, 2026 primary auction &amp; Dec 11 secondary quotes
              </span>
            </div>

            <div className="w-full">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-y border-slate-200 text-[8px] sm:text-[10.5px] leading-tight font-medium text-slate-500">
                    <th className="py-1.5 pr-1 sm:pr-1.5 font-medium">Security</th>
                    <th className="py-1.5 px-0.5 sm:px-1 text-right font-medium whitespace-nowrap">Offer</th>
                    <th className="py-1.5 px-0.5 sm:px-1 text-right font-medium whitespace-nowrap">
                      Nov 16
                    </th>
                    <th className="py-1.5 px-0.5 sm:px-1 text-right font-medium whitespace-nowrap">
                      Sec.
                    </th>
                    <th className="py-1.5 px-0.5 sm:px-1 text-right font-medium sm:whitespace-nowrap">
                      Expected
                    </th>
                    <th className="py-1.5 pl-0.5 sm:px-1 text-right font-medium sm:whitespace-nowrap">
                      Base Call
                    </th>
                    <th className="py-1.5 pl-2 font-medium hidden lg:table-cell">
                      Key Pricing Driver
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[8.5px] sm:text-[11px] lg:text-xs tracking-[-0.02em] sm:tracking-normal">
                  {BOND_FORECASTS.map((row) => (
                    <tr key={row.security} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2 pr-1 sm:pr-1.5 align-top min-w-0">
                        <div className="font-semibold text-slate-900 tracking-tight sm:whitespace-nowrap">
                          {row.security}
                        </div>
                        <div className="text-[8px] sm:text-[10px] text-slate-500 leading-snug sm:whitespace-nowrap">
                          {row.subtitle}
                        </div>
                        <div className="text-[8px] sm:text-[10px] text-slate-600 mt-1 leading-snug lg:hidden">
                          {row.driver}
                        </div>
                      </td>
                      <td className="py-2 px-0.5 sm:px-1 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap align-top">
                        {row.offer}
                      </td>
                      <td className="py-2 px-0.5 sm:px-1 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap align-top">
                        {row.novStop}
                      </td>
                      <td className="py-2 px-0.5 sm:px-1 text-right font-mono tabular-nums text-slate-600 sm:whitespace-nowrap align-top leading-tight">
                        {row.secondary}
                      </td>
                      <td className="py-2 px-0.5 sm:px-1 text-right font-mono tabular-nums font-medium text-slate-800 sm:whitespace-nowrap align-top leading-tight">
                        {row.expectedRange.replace(/\s*–\s*/g, '–')}
                      </td>
                      <td className="py-2 pl-0.5 sm:px-1 text-right font-mono tabular-nums whitespace-nowrap align-top">
                        <div className="font-semibold text-slate-950">{row.baseCall}</div>
                        <div className="text-[7.5px] sm:text-[10px] text-amber-700">{row.deltaBps}</div>
                      </td>
                      <td className="py-2 pl-2 text-[11px] text-slate-600 leading-snug align-top hidden lg:table-cell max-w-[340px]">
                        {row.driver}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Scenario Bounds */}
            <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap items-baseline gap-x-5 gap-y-1.5 text-[11px] text-slate-600 tabular-nums">
              <span>
                <span className="font-semibold text-slate-900">Expected Allotment:</span>{' '}
                ₦1.40T – ₦1.80T vs ₦2.00T offer
              </span>
              <span>
                <span className="font-semibold text-emerald-800">Bull Case (16.85%–17.05%):</span>{' '}
                DMO rations fill below ₦1.20T &amp; Nov CPI prints lower
              </span>
              <span>
                <span className="font-semibold text-rose-800">Bear Case (17.50%–17.85%):</span>{' '}
                DMO forces full ₦2.00T fiscal funding amid Dec 16 NTB settlement clash
              </span>
            </div>
          </div>

          {/* 6-Pillar Macro, Liquidity & Demand Analysis */}
          <div className="px-4 sm:px-5 py-4 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5">
            {ANALYSIS_PILLARS.map((pillar) => (
              <div key={pillar.title} className="space-y-1.5">
                <h3 className="text-xs font-semibold text-slate-900">{pillar.title}</h3>
                <p className="text-xs text-slate-600 leading-relaxed tabular-nums">
                  {pillar.body}
                </p>
              </div>
            ))}
          </div>

          {/* Desk Takeaway Footer */}
          <div className="px-4 sm:px-5 py-3 bg-slate-50/60 border-t border-slate-200 text-[11px] text-slate-600 leading-relaxed">
            <span className="font-semibold text-slate-900">Desk Takeaway:</span> The tug-of-war on
            Monday is between{' '}
            <span className="font-medium text-slate-800">
              record December maturity cash + disinflation (14.06% CPI)
            </span>{' '}
            and{' '}
            <span className="font-medium text-slate-800">
              aggressive CBN short-end repricing (17.75% 364d NTB / 18.32% OMO), heavy 2028/2030
              supply (₦1.45T), and Jan 16 election caution
            </span>
            . Unless the DMO abandons its November rate ceiling to take the entire ₦2.00T, clearing
            yields should settle in the low-to-mid 17% range — widest on the 2028 and 2030
            re-openings (17.20%–17.50%) and tightest on the scarce 2033 benchmark (17.00%–17.25%).
          </div>
        </div>
    </article>
  );
}
