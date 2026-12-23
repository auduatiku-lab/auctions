import type { AuctionRecord, SecondaryMarketApiResponse } from '../types/auction';
import { formatCompactNairaBn, formatDate } from '../utils/formatters';

interface BillsAuctionOutlookNoteProps {
  auctions: AuctionRecord[];
  secondaryData: SecondaryMarketApiResponse | null;
}

interface BillForecastRow {
  tenor: string;
  subtitle: string;
  offer: string;
  prevStop: string;
  prevTrueYield: string;
  expectedRange: string;
  baseCall: string;
  baseTrueYield: string;
  deltaBps: string;
  driver: string;
}

const BILL_FORECASTS: BillForecastRow[] = [
  {
    tenor: '91-Day NTB',
    subtitle: 'Maturing Mar 25, 2027 · 10% of offer',
    offer: '₦100B',
    prevStop: '16.49%',
    prevTrueYield: '17.20%',
    expectedRange: '16.40% – 16.65%',
    baseCall: '16.50%',
    baseTrueYield: '17.21%',
    deltaBps: '+1 bp',
    driver:
      'Still undersubscribed (₦83.97B bids vs ₦100B offer on Dec 16) as ~17.2% true yield sits ~280 bps below ~20.00% OPR.',
  },
  {
    tenor: '182-Day NTB',
    subtitle: 'Maturing Jun 24, 2027 · 10% of offer',
    offer: '₦100B',
    prevStop: '16.66%',
    prevTrueYield: '18.17%',
    expectedRange: '16.60% – 16.85%',
    baseCall: '16.70%',
    baseTrueYield: '18.22%',
    deltaBps: '+4 bps',
    driver:
      'Light belly demand (₦60.23B bids vs ₦100B offer on Dec 16); banks prefer the 364-day line (>21.7% TY) or OMO maturities.',
  },
  {
    tenor: '364-Day NTB',
    subtitle: 'Maturing Dec 23, 2027 · 80% of offer',
    offer: '₦800B',
    prevStop: '17.85%',
    prevTrueYield: '21.72%',
    expectedRange: '17.65% – 18.10%',
    baseCall: '17.85%',
    baseTrueYield: '21.72%',
    deltaBps: 'Flat',
    driver:
      '~₦4.6T in Dec 21–23 inflows (₦2.52T OMO maturity, FAAC, bond coupons & payroll) offsets a 4th consecutive weekly ₦1T offer; clearing hinges on CBN allotment size.',
  },
];

interface AnalysisPillar {
  title: string;
  body: string;
}

const ANALYSIS_PILLARS: AnalysisPillar[] = [
  {
    title: '01. System Liquidity Wave: ~₦4.6T Hitting Ahead of Dec 23',
    body: 'Unlike last week’s severe settlement squeeze, Wednesday’s additional ₦1.00T NTB auction sits immediately behind a massive 72-hour wall of cash: ₦432.19B in FGN Bond coupons on Mon, Dec 21; ₦2.52T in 141-day OMO maturities plus ~₦1.20T in estimated Dec FAAC bank credits on Tue, Dec 22; and ~₦450B in federal TSA payroll/pension releases on Wed, Dec 23 (plus ₦11.03B NTB maturity on Dec 24). Even after digesting ₦1.18T of Dec 14 bond settlement (Dec 16) and ₦2.09T of Dec 16 NTB settlement (Dec 17), net system liquidity is set to swing sharply positive into the bidding window — though CBN OMO mop-up and 45% CRR debit risk keep OPR anchored near ~20.00%.',
  },
  {
    title: '02. Dec 16 Clearing Recap & CBN / DMO Playbook',
    body: 'At Wednesday’s Dec 16 additional auction (₦1.00T offer), total subscriptions surged to ₦3.68T (3.68x offer), with ₦3.54T (96%) crowded into the 364-day bill (bid range 16.64%–19.30%). CBN/DMO over-allotted 2.09x to ₦2.09T (₦1.95T in 364d) while allowing only modest stop-rate drift: 91d +15 bps to 16.49%, 182d +7 bps to 16.66%, and 364d +10 bps to 17.85% (21.72% TY). Calling a fourth consecutive weekly NTB auction for Dec 23 (another ₦1.00T, 80% 364d, settling Christmas Eve) underscores active fiscal front-loading and liquidity absorption ahead of Tuesday’s ₦2.52T OMO redemption.',
  },
  {
    title: '03. Inflation Backdrop, MPC Stance & Real Yield Cushion',
    body: 'With MPR held firmly at 23.00% (+50/-300 bps corridor, 45% CRR) following the 308th MPC meeting and headline inflation moderating near ~14% (food ~19%, core ~10.8%), a 364-day NTB clearing around 17.85% (21.72% effective yield) locks in roughly +750 bps of positive real return over headline CPI. Pre-election fiscal spending ahead of January 2027 and year-end FX demand keep the CBN committed to positive real short-end yields, limiting the scope for any steep stop-rate collapse despite surging inflows.',
  },
  {
    title: '04. OMO Sterilization Risk & Cross-Market Relative Value',
    body: 'The single biggest swing factor for Dec 23 is whether the CBN floats an OMO auction on Tue, Dec 22 to sterilize the ₦2.52T OMO maturity before Wednesday’s NTB window opens. Recent OMO clearing levels (~19.97%–20.01% true yield on 166d–271d paper) sit roughly 170 bps BELOW the 364-day NTB true yield (21.72%), giving domestic banks and crossover desks a strong relative-value incentive to bid aggressively on the 1-year NTB — provided an oversized OMO tender does not drain the maturity cash a day early.',
  },
  {
    title: '05. Local Bank, PFA & Money-Market Fund Bidding Math',
    body: 'Funding math keeps demand heavily bifurcated across the curve. At ~20.00% OPR, 91-day (~17.2% TY) and 182-day (~18.2% TY) bills carry negatively by ~180–280 bps, explaining why both tranches remained under-bid on Dec 16 (₦144.2B combined vs ₦200B offered). By contrast, the 364-day bill offers ~+170 bps positive carry over OPR and zero duration risk compared with 7–10 year bonds. Expect PFAs, money-market funds, and bank treasuries deploying Dec 21–22 coupon and OMO cash to push total bids back toward ₦2.5T–₦3.5T, overwhelmingly in 364-day paper.',
  },
  {
    title: '06. Year-End Settlement Logistics & Secondary Curve Alignment',
    body: 'Because settlement falls on Thu, Dec 24 (Christmas Eve), institutional desks typically finalize year-end balance-sheet liquidity early in the week, concentrating real money demand into Tuesday–Wednesday deployment. On the FMDQ secondary board, newly issued Dec 16, 2027 bills are quoted tightly around ~17.70%–17.95% discount (~21.5%–21.9% TY), leaving primary clearing closely aligned with secondary mid-levels unless CBN repeats a >₦2.0T over-allotment.',
  },
];

export function BillsAuctionOutlookNote({
  auctions,
  secondaryData,
}: BillsAuctionOutlookNoteProps) {
  const latestNtb = auctions.find((a) => a.type === 'NTB' && a.status === 'published') ?? null;
  const totalSub = latestNtb
    ? latestNtb.tranches.reduce((s, t) => s + (t.subscribedBn ?? 0), 0)
    : 0;
  const totalAllot = latestNtb
    ? latestNtb.tranches.reduce((s, t) => s + (t.allottedBn ?? 0), 0)
    : 0;

  return (
    <article
      aria-label="Pre-auction stop-rate outlook for NTB auctions"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      {/* Header Bar */}
      <div className="px-4 sm:px-5 py-3.5">
        <div className="space-y-0.5 min-w-0">
          <h2 className="font-display text-sm font-semibold text-slate-900">
            Pre-Auction Stop-Rate Outlook — Wed, Dec 23, 2026 Additional NTB Auction
          </h2>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 tabular-nums">
            <span>Prepared Dec 18, 2026</span>
            <span aria-hidden="true">·</span>
            <span>₦1.00T Offer (Revised Q4 Calendar)</span>
            <span aria-hidden="true">·</span>
            <span>Settlement Dec 24, 2026</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-slate-700">
              Expected 364-Day Stop Rate: 17.65% – 18.10% (21.4% – 22.1% TY)
            </span>
          </div>
        </div>
      </div>

      {latestNtb && latestNtb.auctionDate >= '2026-12-23' && (
        <div className="px-4 sm:px-5 py-3 bg-emerald-50/70 border-t border-emerald-200/80 text-xs text-slate-800 leading-relaxed">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="font-semibold text-emerald-900">
              Latest Live NTB Clearing ({formatDate(latestNtb.auctionDate)}):
            </span>
            <span className="font-mono text-[11px] text-slate-600 tabular-nums">
              Bids {formatCompactNairaBn(totalSub)} · Allotted {formatCompactNairaBn(totalAllot)}
              {secondaryData?.moneyMarket.oprPct !== null &&
              secondaryData?.moneyMarket.oprPct !== undefined
                ? ` · FMDQ OPR ${secondaryData.moneyMarket.oprPct.toFixed(2)}% (${formatDate(secondaryData.asOfDate)})`
                : ''}
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums">
            {latestNtb.tranches.map((t) => (
              <span key={t.tenor}>
                <span className="font-sans font-semibold text-slate-700">{t.tenor}:</span>{' '}
                <span className="font-bold text-slate-900">
                  {t.stopRate !== null ? `${t.stopRate.toFixed(2)}%` : '—'}
                </span>
                {t.secondaryRate !== null && (
                  <span className="text-slate-500"> ({t.secondaryRate.toFixed(2)}% TY)</span>
                )}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="border-t border-slate-200">
        {/* Executive Summary Strip */}
        <div className="px-4 sm:px-5 py-3.5 bg-slate-50/70 border-b border-slate-200 text-xs text-slate-700 leading-relaxed">
          <span className="font-semibold text-slate-900">Base-Case View:</span>{' '}
          Expect stop rates to hold{' '}
          <span className="font-mono font-semibold text-slate-900 tabular-nums">
            broadly flat (+0 to +4 bps)
          </span>{' '}
          versus Dec 16’s clearing levels, with the benchmark 364-day bill anchoring near{' '}
          <span className="font-mono font-semibold text-slate-900 tabular-nums">
            17.85% (21.72% true yield)
          </span>{' '}
          within a{' '}
          <span className="font-mono font-medium text-slate-900 tabular-nums">
            17.65%–18.10%
          </span>{' '}
          band. A fourth consecutive weekly NTB offer (₦800B in 364-day bills) settling on
          Christmas Eve keeps upward supply pressure intact after ₦2.09T was absorbed on Dec 16.
          However, roughly{' '}
          <span className="font-mono font-medium text-slate-900 tabular-nums">
            ₦4.6T
          </span>{' '}
          in Dec 21–23 system inflows (led by Tuesday’s ₦2.52T OMO maturity, ~₦1.20T FAAC,
          ₦432B bond coupons, and payroll) should generate another heavy 364-day order book and
          keep yields range-bound unless the CBN sterilizes aggressively with both a Tuesday OMO
          and another{' '}
          <span className="font-mono font-medium text-slate-900 tabular-nums">
            &gt;₦2.00T
          </span>{' '}
          NTB over-allotment.
        </div>

        {/* Expected Stop Rates Table */}
        <div className="px-2.5 sm:px-5 pt-4 pb-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2.5">
            <h3 className="text-xs font-semibold text-slate-900">
              Expected Clearing Stop Rates &amp; True Yields by Tenor
            </h3>
            <span className="text-[11px] text-slate-500 tabular-nums">
              Comparison vs Dec 16, 2026 NTB PMA (₦3.68T bids · ₦2.09T allotted)
            </span>
          </div>

          <div className="w-full">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-y border-slate-200 text-[8px] sm:text-[10.5px] leading-tight font-medium text-slate-500">
                  <th className="py-1.5 pr-1 sm:pr-1.5 font-medium">Tenor</th>
                  <th className="py-1.5 px-0.5 sm:px-1 text-right font-medium whitespace-nowrap">Offer</th>
                  <th className="py-1.5 px-0.5 sm:px-1 text-right font-medium whitespace-nowrap">
                    Dec 16
                  </th>
                  <th className="py-1.5 px-0.5 sm:px-1 text-right font-medium sm:whitespace-nowrap">
                    Expected
                  </th>
                  <th className="py-1.5 px-0.5 sm:px-1 text-right font-medium sm:whitespace-nowrap">
                    Base Call
                  </th>
                  <th className="py-1.5 pl-0.5 sm:px-1 text-right font-medium whitespace-nowrap">
                    Yield
                  </th>
                  <th className="py-1.5 pl-2 font-medium hidden lg:table-cell">
                    Key Pricing Driver
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[8.5px] sm:text-[11px] lg:text-xs tracking-[-0.02em] sm:tracking-normal">
                {BILL_FORECASTS.map((row) => (
                  <tr key={row.tenor} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-2 pr-1 sm:pr-1.5 align-top min-w-0">
                      <div className="font-semibold text-slate-900 sm:whitespace-nowrap">
                        {row.tenor}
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
                    <td className="py-2 px-0.5 sm:px-1 text-right font-mono tabular-nums whitespace-nowrap align-top">
                      <div className="text-slate-700">{row.prevStop}</div>
                      <div className="text-[7.5px] sm:text-[10px] text-slate-400">TY {row.prevTrueYield}</div>
                    </td>
                    <td className="py-2 px-0.5 sm:px-1 text-right font-mono tabular-nums font-medium text-slate-800 sm:whitespace-nowrap align-top leading-tight">
                      {row.expectedRange.replace(/\s*–\s*/g, '–')}
                    </td>
                    <td className="py-2 px-0.5 sm:px-1 text-right font-mono tabular-nums whitespace-nowrap align-top">
                      <div className="font-semibold text-slate-950">{row.baseCall}</div>
                      <div className="text-[7.5px] sm:text-[10px] text-amber-700">{row.deltaBps}</div>
                    </td>
                    <td className="py-2 pl-0.5 sm:px-1 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap align-top">
                      {row.baseTrueYield}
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
              ₦1.20T – ₦1.80T vs ₦1.00T offer (&gt;90% in 364-Day)
            </span>
            <span>
              <span className="font-semibold text-emerald-800">Bull Case (364d: 17.45%–17.65%):</span>{' '}
              ₦2.52T OMO maturity + FAAC floods &gt;₦3.5T bids with no Tue OMO &amp; CBN caps fill near ₦1.00T
            </span>
            <span>
              <span className="font-semibold text-rose-800">Bear Case (364d: 18.10%–18.45%):</span>{' '}
              Heavy Tue OMO mop-up + another &gt;₦2.00T NTB over-allotment pushes clearing past 18.10%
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
          <span className="font-semibold text-slate-900">Desk Takeaway:</span> Watch Tuesday,
          Dec 22 closely for a CBN OMO mop-up against the{' '}
          <span className="font-medium text-slate-800">₦2.52T OMO maturity</span>. If no OMO
          hits (or sizing is modest), surplus liquidity from OMO, FAAC, and Dec 21 bond coupons
          should compress 364-day stop rates toward{' '}
          <span className="font-mono font-medium text-slate-900 tabular-nums">17.65%–17.85%</span>;
          if CBN aggressively mops up Tuesday cash and repeats a ₦2T+ NTB fill on Wednesday, expect
          364-day clearing to drift toward{' '}
          <span className="font-mono font-medium text-slate-900 tabular-nums">17.95%–18.15%</span>{' '}
          while 91- and 182-day tranches remain lightly bid.
        </div>
      </div>
    </article>
  );
}
