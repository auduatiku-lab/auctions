import type { AuctionRecord, InstrumentType } from '../types/auction';
import {
  formatBpsDelta,
  formatDate,
  formatNairaBn,
  getAuctionTotals,
  isPendingAuction,
} from '../utils/formatters';

interface BenchmarkStripProps {
  allAuctions: AuctionRecord[];
  filteredAuctions: AuctionRecord[];
  onJumpToAuction: (auctionId: string, type: InstrumentType) => void;
}

export function BenchmarkStrip({
  allAuctions,
  filteredAuctions,
  onJumpToAuction,
}: BenchmarkStripProps) {
  const pendingNtb = allAuctions.find((a) => a.type === 'NTB' && isPendingAuction(a));
  const latestNtb = allAuctions.find((a) => a.type === 'NTB' && !isPendingAuction(a));
  const latestOmo = allAuctions.find((a) => a.type === 'OMO' && !isPendingAuction(a));
  const latestBond = allAuctions.find((a) => a.type === 'BOND' && !isPendingAuction(a));

  const ntb364 = latestNtb?.tranches.find((t) => t.tenor === '364-Day');
  const ntb91 = latestNtb?.tranches.find((t) => t.tenor === '91-Day');
  const ntb182 = latestNtb?.tranches.find((t) => t.tenor === '182-Day');

  const omoLong = latestOmo?.tranches[latestOmo.tranches.length - 1];
  const omoShort = latestOmo?.tranches[0];
  const omoTotals = latestOmo ? getAuctionTotals(latestOmo) : null;

  const bondBenchmark = latestBond?.tranches[latestBond.tranches.length - 1];
  const bondTotals = latestBond ? getAuctionTotals(latestBond) : null;

  const publishedFiltered = filteredAuctions.filter((a) => !isPendingAuction(a));
  const filteredAllottedBn = publishedFiltered.reduce(
    (sum, a) => sum + (getAuctionTotals(a).totalAllottedBn ?? 0),
    0
  );
  const filteredOfferedBn = publishedFiltered.reduce(
    (sum, a) => sum + getAuctionTotals(a).offeredBn,
    0
  );
  const filteredSubscribedBn = publishedFiltered.reduce(
    (sum, a) => sum + (getAuctionTotals(a).subscribedBn ?? 0),
    0
  );
  const avgCover = filteredAllottedBn > 0 ? filteredSubscribedBn / filteredAllottedBn : 0;

  return (
    <section
      aria-label="Latest benchmark auction clearing rates"
      className="bg-white border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200"
    >
      {/* Latest NTB */}
      {latestNtb && ntb364 && ntb364.stopRate !== null && (
        <button
          type="button"
          onClick={() => onJumpToAuction((pendingNtb ?? latestNtb).id, 'NTB')}
          className="text-left p-5 hover:bg-slate-50/80 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700"
        >
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
            <span className="font-semibold text-emerald-800">NTB · 364-Day</span>
            <span className="tabular-nums">{formatDate(latestNtb.auctionDate)}</span>
          </div>
          <div className="mt-2 flex items-baseline gap-2.5">
            <span className="font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {ntb364.stopRate.toFixed(2)}%
            </span>
            {ntb364.rateChangeBps !== null && (
              <span
                className={`font-mono text-xs font-medium tabular-nums ${
                  ntb364.rateChangeBps > 0
                    ? 'text-rose-700'
                    : ntb364.rateChangeBps < 0
                    ? 'text-emerald-700'
                    : 'text-slate-500'
                }`}
              >
                {formatBpsDelta(ntb364.rateChangeBps)}
              </span>
            )}
          </div>
          <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums truncate">
            {pendingNtb ? (
              <span className="text-amber-800 font-sans font-medium">
                {formatDate(pendingNtb.auctionDate)} results pending (₦800B)
              </span>
            ) : (
              <>
                91d {ntb91?.stopRate?.toFixed(2)}% · 182d {ntb182?.stopRate?.toFixed(2)}%
              </>
            )}
          </div>
        </button>
      )}

      {/* Latest OMO */}
      {latestOmo &&
        omoLong &&
        omoLong.stopRate !== null &&
        omoShort &&
        omoShort.stopRate !== null &&
        omoTotals &&
        omoTotals.totalAllottedBn !== null && (
          <button
            type="button"
            onClick={() => onJumpToAuction(latestOmo.id, 'OMO')}
            className="text-left p-5 hover:bg-slate-50/80 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700"
          >
            <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
              <span className="font-semibold text-amber-800">OMO · {omoLong.tenor}</span>
              <span className="tabular-nums">{formatDate(latestOmo.auctionDate)}</span>
            </div>
            <div className="mt-2 flex items-baseline gap-2.5">
              <span className="font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                {omoLong.stopRate.toFixed(2)}%
              </span>
              {omoLong.rateChangeBps !== null && (
                <span
                  className={`font-mono text-xs font-medium tabular-nums ${
                    omoLong.rateChangeBps > 0
                      ? 'text-rose-700'
                      : omoLong.rateChangeBps < 0
                      ? 'text-emerald-700'
                      : 'text-slate-500'
                  }`}
                >
                  {formatBpsDelta(omoLong.rateChangeBps)}
                </span>
              )}
            </div>
            <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums truncate">
              {omoShort.tenor} {omoShort.stopRate.toFixed(2)}% ·{' '}
              {formatNairaBn(omoTotals.totalAllottedBn)} sold
            </div>
          </button>
        )}

      {/* Latest FGN Bond */}
      {latestBond &&
        bondBenchmark &&
        bondBenchmark.stopRate !== null &&
        bondTotals &&
        bondTotals.totalAllottedBn !== null && (
          <button
            type="button"
            onClick={() => onJumpToAuction(latestBond.id, 'BOND')}
            className="text-left p-5 hover:bg-slate-50/80 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700 sm:border-t lg:border-t-0 border-slate-200"
          >
            <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
              <span className="font-semibold text-blue-900">
                FGN Bond · {bondBenchmark.tenor}
              </span>
              <span className="tabular-nums">{formatDate(latestBond.auctionDate)}</span>
            </div>
            <div className="mt-2 flex items-baseline gap-2.5">
              <span className="font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                {bondBenchmark.stopRate.toFixed(2)}%
              </span>
              <span className="text-xs text-slate-500">Marginal</span>
            </div>
            <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums truncate">
              {bondBenchmark.securityName} · {formatNairaBn(bondTotals.totalAllottedBn)}
            </div>
          </button>
        )}

      {/* Filtered Archive Totals */}
      <div className="p-5 sm:border-t lg:border-t-0 border-slate-200">
        <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
          <span className="font-semibold text-slate-700">Published Allotments</span>
          <span className="tabular-nums">{publishedFiltered.length} settled</span>
        </div>
        <div className="mt-2 flex items-baseline gap-2.5">
          <span className="font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {formatNairaBn(filteredAllottedBn)}
          </span>
        </div>
        <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums truncate">
          Offered {formatNairaBn(filteredOfferedBn)} · Avg cover {avgCover.toFixed(2)}x
        </div>
      </div>
    </section>
  );
}
