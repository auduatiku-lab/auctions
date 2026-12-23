import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, PencilLine } from 'lucide-react';
import type { AuctionRecord, AuctionTranche } from '../types/auction';
import { getBondTotalIssuanceBn } from '../data/bondIssuance';
import {
  buildAuctionClipboardSummary,
  computeTrueYield,
  formatCompactBpsDelta,
  formatCompactNairaBn,
  formatDate,
  formatNairaBn,
  formatShortDate,
  getAuctionTotals,
  getInstrumentMeta,
} from '../utils/formatters';

interface AuctionFeedCardProps {
  auction: AuctionRecord;
  previousSameTypeAuction?: AuctionRecord;
  isLatestOverall: boolean;
  isHighlighted?: boolean;
  isUserUpdated?: boolean;
  onSaveResults?: (auctionId: string, updatedTranches: AuctionTranche[]) => void;
}

interface DraftTrancheValues {
  subscribedBn: string;
  allottedBn: string;
  stopRate: string;
}

export function AuctionFeedCard({
  auction,
  previousSameTypeAuction,
  isLatestOverall,
  isHighlighted = false,
  isUserUpdated = false,
  onSaveResults,
}: AuctionFeedCardProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<DraftTrancheValues[]>(() =>
    auction.tranches.map((t) => ({
      subscribedBn: t.subscribedBn !== null ? String(t.subscribedBn) : '',
      allottedBn: t.allottedBn !== null ? String(t.allottedBn) : '',
      stopRate: t.stopRate !== null ? String(t.stopRate) : '',
    }))
  );

  const totals = getAuctionTotals(auction);
  const meta = getInstrumentMeta(auction.type);
  const hasNonComp = totals.nonCompetitiveBn > 0;
  const canEdit = Boolean(onSaveResults) && (totals.pending || isUserUpdated);

  const handleOpenEditor = () => {
    setDrafts(
      auction.tranches.map((t) => ({
        subscribedBn: t.subscribedBn !== null ? String(t.subscribedBn) : '',
        allottedBn: t.allottedBn !== null ? String(t.allottedBn) : '',
        stopRate: t.stopRate !== null ? String(t.stopRate) : '',
      }))
    );
    setFormError(null);
    setIsEditing(true);
  };

  const handleDraftChange = (
    idx: number,
    field: keyof DraftTrancheValues,
    value: string
  ) => {
    setDrafts((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, [field]: value } : item))
    );
  };

  const handleSubmitResults = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveResults) return;

    const updatedTranches: AuctionTranche[] = [];
    for (let i = 0; i < auction.tranches.length; i++) {
      const base = auction.tranches[i];
      const draft = drafts[i];
      const stopRate = Number.parseFloat(draft.stopRate);
      const subscribedBn = Number.parseFloat(draft.subscribedBn);
      const allottedBn = Number.parseFloat(draft.allottedBn);

      if (
        Number.isNaN(stopRate) ||
        stopRate <= 0 ||
        stopRate > 50 ||
        Number.isNaN(subscribedBn) ||
        subscribedBn < 0 ||
        Number.isNaN(allottedBn) ||
        allottedBn < 0
      ) {
        setFormError(
          `Enter valid positive numbers for ${base.tenor} (stop rate, subscriptions in ₦B, and allotment in ₦B).`
        );
        return;
      }

      const prevMatch = previousSameTypeAuction?.tranches.find(
        (pt) => pt.tenor === base.tenor && pt.stopRate !== null
      );
      const rateChangeBps =
        prevMatch && prevMatch.stopRate !== null
          ? Math.round((stopRate - prevMatch.stopRate) * 100)
          : null;

      const secondaryRate =
        base.secondaryRateLabel === 'True Yield' && base.daysToMaturity
          ? computeTrueYield(stopRate, base.daysToMaturity)
          : base.secondaryRate ?? stopRate;

      updatedTranches.push({
        ...base,
        stopRate: Number(stopRate.toFixed(2)),
        subscribedBn: Number(subscribedBn.toFixed(2)),
        allottedBn: Number(allottedBn.toFixed(2)),
        rateChangeBps,
        secondaryRate,
      });
    }

    onSaveResults(auction.id, updatedTranches);
    setFormError(null);
    setIsEditing(false);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(buildAuctionClipboardSummary(auction));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <article
      id={`auction-${auction.id}`}
      className={`bg-white border rounded-lg transition-colors duration-200 scroll-mt-24 ${
        isHighlighted
          ? 'border-emerald-600 ring-1 ring-emerald-600/20'
          : 'border-slate-200 hover:border-slate-300'
      }`}
    >
      {/* Auction Header Bar */}
      <div className="px-3.5 sm:px-4 py-3 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="font-display text-sm sm:text-[15px] font-semibold text-slate-900 tabular-nums">
              {formatDate(auction.auctionDate)}
            </h3>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className={`text-xs sm:text-[13px] font-semibold ${meta.accentText}`}>
              {meta.shortLabel}
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="text-xs text-slate-500">{auction.issuer}</span>
            <span aria-hidden="true" className="text-slate-300 hidden sm:inline">
              ·
            </span>
            <span className="text-xs text-slate-500 hidden sm:inline tabular-nums">
              Settlement {formatDate(auction.settlementDate)}
            </span>
            {totals.pending ? (
              <>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="text-xs font-semibold text-amber-800">
                  Results pending
                </span>
              </>
            ) : isLatestOverall ? (
              <>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="text-xs font-semibold text-emerald-700">
                  Most recent
                </span>
              </>
            ) : null}
          </div>
        </div>

        {/* Aggregate auction metrics */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <div className="flex items-baseline gap-1.5">
            <span className="text-slate-500">Offered</span>
            <span className="font-mono font-medium text-slate-900 tabular-nums">
              {formatNairaBn(totals.offeredBn)}
            </span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-slate-500">Subscribed</span>
            <span className="font-mono font-medium text-slate-900 tabular-nums">
              {totals.subscribedBn !== null ? (
                formatNairaBn(totals.subscribedBn)
              ) : (
                <span className="font-sans text-slate-400">Pending</span>
              )}
            </span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-slate-500">Allotted</span>
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              {totals.totalAllottedBn !== null ? (
                formatNairaBn(totals.totalAllottedBn)
              ) : (
                <span className="font-sans font-normal text-slate-400">Pending</span>
              )}
            </span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-slate-500">Cover</span>
            <span
              className={`font-mono font-semibold tabular-nums ${
                totals.bidToCover === null
                  ? 'text-slate-400'
                  : totals.bidToCover >= 2.0
                  ? 'text-emerald-700'
                  : totals.bidToCover < 1.0
                  ? 'text-amber-700'
                  : 'text-slate-900'
              }`}
            >
              {totals.bidToCover !== null ? `${totals.bidToCover.toFixed(2)}x` : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Inline Tenor / Security Breakdown Table */}
      <div className="w-full">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50/50 text-[7px] sm:text-[10.5px] lg:text-[11px] leading-tight font-medium text-slate-500">
              <th scope="col" className="py-1.5 pl-1.5 sm:pl-3.5 pr-0.5 sm:pr-1 sm:whitespace-nowrap">
                {auction.type === 'BOND' ? 'Security' : 'Tenor'}
              </th>
              <th scope="col" className="py-1.5 px-0.5 sm:px-1.5 sm:whitespace-nowrap">
                <span className="sm:hidden">Mat.</span>
                <span className="hidden sm:inline">Maturity</span>
              </th>
              <th scope="col" className="py-1.5 px-0.5 sm:px-1.5 text-right whitespace-nowrap">
                <span className="sm:hidden">Off.</span>
                <span className="hidden sm:inline">Offered</span>
              </th>
              <th scope="col" className="py-1.5 px-0.5 sm:px-1.5 text-right whitespace-nowrap">
                <span className="sm:hidden">Sub.</span>
                <span className="hidden sm:inline">Subscr.</span>
              </th>
              <th scope="col" className="py-1.5 px-0.5 sm:px-1.5 text-right whitespace-nowrap">
                <span className="sm:hidden">Allot.</span>
                <span className="hidden sm:inline">Allotted</span>
              </th>
              <th scope="col" className="py-1.5 px-0.5 sm:px-1.5 text-right whitespace-nowrap">
                <span className="sm:hidden">Cov.</span>
                <span className="hidden sm:inline">Cover</span>
              </th>
              <th scope="col" className="py-1.5 px-0.5 sm:px-1.5 text-right whitespace-nowrap">
                {auction.type === 'BOND' ? (
                  <>
                    <span className="sm:hidden">Marg.</span>
                    <span className="hidden sm:inline">Marginal</span>
                  </>
                ) : (
                  'Stop'
                )}
              </th>
              <th scope="col" className="py-1.5 px-0.5 sm:px-1.5 text-right whitespace-nowrap">
                Chg
              </th>
              <th scope="col" className="py-1.5 pl-0.5 sm:pl-1.5 pr-1.5 sm:pr-3.5 text-right whitespace-nowrap">
                {auction.type === 'BOND' ? (
                  <>
                    <span className="sm:hidden">Iss.</span>
                    <span className="hidden sm:inline">Issuance</span>
                  </>
                ) : (
                  'Yield'
                )}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-[7.5px] sm:text-[11px] lg:text-xs tracking-[-0.03em] sm:tracking-normal">
            {auction.tranches.map((tranche) => {
              const totalTrancheAllot =
                tranche.allottedBn !== null
                  ? tranche.allottedBn + (tranche.nonCompetitiveBn ?? 0)
                  : null;
              const cover =
                tranche.subscribedBn !== null &&
                totalTrancheAllot !== null &&
                totalTrancheAllot > 0
                  ? tranche.subscribedBn / totalTrancheAllot
                  : null;

              return (
                <tr
                  key={`${auction.id}-${tranche.tenor}-${tranche.securityName ?? ''}`}
                  className="hover:bg-slate-50/70 transition-colors duration-100"
                >
                  <td className="py-1.5 pl-1.5 sm:pl-3.5 pr-0.5 sm:pr-1 align-top">
                    {tranche.securityName ? (
                      <div className="leading-tight">
                        <div className="font-medium text-slate-900 tracking-tight sm:whitespace-nowrap">
                          {tranche.securityName}
                        </div>
                        <div className="text-[7px] sm:text-[10.5px] text-slate-500 sm:whitespace-nowrap">
                          {tranche.tenor}
                          {tranche.issueType ? ` · ${tranche.issueType}` : ''}
                        </div>
                      </div>
                    ) : (
                      <span className="font-medium text-slate-900 sm:whitespace-nowrap">
                        {tranche.tenor}
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 px-0.5 sm:px-1.5 align-top text-slate-600 font-mono text-[7px] sm:text-[10.5px] lg:text-[11px] tabular-nums sm:whitespace-nowrap leading-tight">
                    {formatShortDate(tranche.maturityDate)}
                  </td>
                  <td className="py-1.5 px-0.5 sm:px-1.5 align-top text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                    {formatCompactNairaBn(tranche.offeredBn)}
                  </td>
                  <td className="py-1.5 px-0.5 sm:px-1.5 align-top text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                    {tranche.subscribedBn !== null ? (
                      formatCompactNairaBn(tranche.subscribedBn)
                    ) : (
                      <span className="font-sans text-[7px] sm:text-[10px] text-slate-400">Pending</span>
                    )}
                  </td>
                  <td className="py-1.5 px-0.5 sm:px-1.5 align-top text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                    {totalTrancheAllot !== null ? (
                      <>
                        {formatCompactNairaBn(totalTrancheAllot)}
                        {tranche.nonCompetitiveBn ? (
                          <span
                            title={`Includes ${formatNairaBn(tranche.nonCompetitiveBn)} non-competitive allotment`}
                            className="text-[7px] sm:text-[9px] text-slate-400 ml-0.5"
                          >
                            *
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <span className="font-sans text-[7px] sm:text-[10px] font-normal text-slate-400">
                        Pending
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 px-0.5 sm:px-1.5 align-top text-right font-mono text-[7px] sm:text-[10.5px] lg:text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                    {cover !== null ? `${cover.toFixed(2)}x` : '—'}
                  </td>
                  <td className="py-1.5 px-0.5 sm:px-1.5 align-top text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                    {tranche.stopRate !== null ? (
                      `${tranche.stopRate.toFixed(
                        auction.type === 'BOND' && tranche.stopRate % 0.01 !== 0 ? 3 : 2
                      )}%`
                    ) : (
                      <span className="font-sans text-[7px] sm:text-[10px] font-medium text-amber-800">
                        Pending
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 px-0.5 sm:px-1.5 align-top text-right font-mono text-[7px] sm:text-[10.5px] lg:text-[11px] tabular-nums whitespace-nowrap">
                    <span
                      className={
                        tranche.rateChangeBps === null
                          ? 'text-slate-400'
                          : tranche.rateChangeBps > 0
                          ? 'text-rose-700 font-medium'
                          : tranche.rateChangeBps < 0
                          ? 'text-emerald-700 font-medium'
                          : 'text-slate-500'
                      }
                    >
                      {formatCompactBpsDelta(tranche.rateChangeBps)}
                    </span>
                  </td>
                  <td
                    className="py-1.5 pl-0.5 sm:pl-1.5 pr-1.5 sm:pr-3.5 align-top text-right font-mono text-slate-700 tabular-nums whitespace-nowrap"
                    title={
                      auction.type === 'BOND' && tranche.securityName
                        ? `Cumulative total issuance outstanding for ${tranche.securityName} after this auction`
                        : undefined
                    }
                  >
                    {auction.type === 'BOND'
                      ? (() => {
                          const totalIssuance =
                            tranche.totalIssuanceBn ??
                            getBondTotalIssuanceBn(tranche.securityName);
                          return totalIssuance !== null ? formatCompactNairaBn(totalIssuance) : '—';
                        })()
                      : tranche.secondaryRate !== null
                      ? `${tranche.secondaryRate.toFixed(2)}%`
                      : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Inline Result Entry Editor (for pending or user-updated auctions) */}
      {isEditing && (
        <form
          onSubmit={handleSubmitResults}
          className="px-4 sm:px-5 py-4 bg-slate-50 border-t border-slate-200 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-display text-xs font-semibold text-slate-900">
              Record Official {formatDate(auction.auctionDate)} {meta.shortLabel} Results
            </h4>
            <span className="text-xs text-slate-500">
              True yield and bps deltas calculate automatically on save.
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5">
            {auction.tranches.map((tranche, idx) => (
              <div
                key={`edit-${auction.id}-${tranche.tenor}`}
                className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-center bg-white border border-slate-200 rounded-md p-2.5"
              >
                <div className="text-xs font-semibold text-slate-900">
                  {tranche.tenor}
                  <span className="block font-mono font-normal text-slate-500">
                    Offered {formatNairaBn(tranche.offeredBn)}
                  </span>
                </div>
                <label className="block">
                  <span className="block text-[11px] text-slate-500 mb-1">
                    Subscriptions (₦B)
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    placeholder="e.g. 45.20"
                    value={drafts[idx]?.subscribedBn ?? ''}
                    onChange={(e) =>
                      handleDraftChange(idx, 'subscribedBn', e.target.value)
                    }
                    className="w-full h-8 px-2.5 font-mono text-xs text-slate-900 bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </label>
                <label className="block">
                  <span className="block text-[11px] text-slate-500 mb-1">
                    Allotted (₦B)
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    placeholder="e.g. 42.10"
                    value={drafts[idx]?.allottedBn ?? ''}
                    onChange={(e) =>
                      handleDraftChange(idx, 'allottedBn', e.target.value)
                    }
                    className="w-full h-8 px-2.5 font-mono text-xs text-slate-900 bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </label>
                <label className="block">
                  <span className="block text-[11px] text-slate-500 mb-1">
                    {meta.rateTerm} (%)
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="50"
                    required
                    placeholder="e.g. 16.50"
                    value={drafts[idx]?.stopRate ?? ''}
                    onChange={(e) =>
                      handleDraftChange(idx, 'stopRate', e.target.value)
                    }
                    className="w-full h-8 px-2.5 font-mono text-xs text-slate-900 bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </label>
              </div>
            ))}
          </div>

          {formError && (
            <p className="text-xs text-rose-700 font-medium">{formError}</p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-xs font-medium text-white bg-emerald-800 rounded-md hover:bg-emerald-900 cursor-pointer"
            >
              Save results
            </button>
          </div>
        </form>
      )}

      {/* Expandable Bid Ranges & Policy Context Drawer */}
      {isExpanded && (
        <div className="px-4 sm:px-5 py-4 bg-slate-50/60 border-t border-slate-200 text-xs text-slate-600 space-y-3">
          <p className="text-slate-700 leading-relaxed max-w-[75ch]">{auction.summary}</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
            <div>
              <div className="font-semibold text-slate-800 mb-1.5">
                Competitive Bid Rate Ranges
              </div>
              <dl className="space-y-1">
                {auction.tranches.map((tranche) => (
                  <div
                    key={`range-${auction.id}-${tranche.tenor}-${tranche.securityName ?? ''}`}
                    className="flex items-center justify-between gap-4 border-b border-slate-200/70 pb-1 last:border-0"
                  >
                    <dt className="text-slate-600 truncate">
                      {tranche.securityName ?? tranche.tenor}
                    </dt>
                    <dd className="font-mono text-slate-900 tabular-nums whitespace-nowrap">
                      {tranche.bidRange ?? (totals.pending ? 'Awaiting release' : 'Not published')}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="space-y-1.5">
              <div className="font-semibold text-slate-800 mb-1.5">
                Auction Metadata
              </div>
              <div className="flex items-center justify-between gap-4 border-b border-slate-200/70 pb-1">
                <span className="text-slate-600">Settlement Date</span>
                <span className="font-mono text-slate-900 tabular-nums">
                  {formatDate(auction.settlementDate)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 border-b border-slate-200/70 pb-1">
                <span className="text-slate-600">MPR at Auction</span>
                <span className="font-mono text-slate-900 tabular-nums">
                  {auction.mprAtAuction.toFixed(2)}%
                </span>
              </div>
              {hasNonComp && (
                <div className="flex items-center justify-between gap-4 border-b border-slate-200/70 pb-1">
                  <span className="text-slate-600">Non-Competitive Allotment (*)</span>
                  <span className="font-mono text-slate-900 tabular-nums">
                    {formatNairaBn(totals.nonCompetitiveBn)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-600">Reference Source</span>
                <span className="text-slate-800">{auction.sourceLabel}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Footer Strip */}
      <div className="px-3 sm:px-5 py-2.5 bg-slate-50/40 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
        <p className="text-[11px] sm:text-xs text-slate-600 leading-snug sm:truncate max-w-full sm:max-w-[60%]">
          {auction.summary}
        </p>
        <div className="flex items-center gap-4 shrink-0">
          {canEdit && !isEditing && (
            <button
              type="button"
              onClick={handleOpenEditor}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:text-emerald-950 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 rounded-sm"
            >
              <PencilLine className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{totals.pending ? 'Enter results' : 'Edit results'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            aria-expanded={isExpanded}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-950 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 rounded-sm"
          >
            <span>{isExpanded ? 'Hide details' : 'Bid ranges & details'}</span>
            {isExpanded ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-950 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 rounded-sm"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                <span className="text-emerald-700">Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>
    </article>
  );
}
