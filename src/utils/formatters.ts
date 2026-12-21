import type { AuctionRecord, AuctionTranche, InstrumentType } from '../types/auction.ts';
import { getBondTotalIssuanceBn } from '../data/bondIssuance.ts';

/**
 * Computes true yield (%) for a discount bill given stop rate (%) and days to maturity.
 */
export function computeTrueYield(stopRatePct: number, days: number): number {
  const r = stopRatePct / 100;
  const trueYield = r / (1 - r * (days / 365));
  return Number((trueYield * 100).toFixed(2));
}

/**
 * Formats NGN billions cleanly into ₦T or ₦B with fixed precision.
 */
export function formatNairaBn(amountBn: number): string {
  if (amountBn >= 1000) {
    return `₦${(amountBn / 1000).toFixed(2)}T`;
  }
  return `₦${amountBn.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}B`;
}

/**
 * Compact NGN formatter for dense institutional tables (drops trailing .00 on whole billions).
 */
export function formatCompactNairaBn(amountBn: number): string {
  if (amountBn >= 1000) {
    return `₦${(amountBn / 1000).toFixed(2)}T`;
  }
  const rounded = Math.round(amountBn * 100) / 100;
  if (Number.isInteger(rounded)) {
    return `₦${rounded.toLocaleString('en-US')}B`;
  }
  return `₦${rounded.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}B`;
}

/**
 * Formats percentage rate cleanly (4 decimals for FGN bond marginal rates when needed, 2 otherwise).
 */
export function formatRate(rate: number, precision = 2): string {
  return `${rate.toFixed(precision)}%`;
}

/**
 * Formats basis-point deltas explicitly (e.g. "+39 bps", "-73 bps", "Flat").
 */
export function formatBpsDelta(bps: number | null): string {
  if (bps === null) return '—';
  if (bps === 0) return 'Flat';
  return `${bps > 0 ? '+' : ''}${bps} bps`;
}

/**
 * Compact bps delta for tight tables (e.g. "+39bp", "-73bp", "Flat").
 */
export function formatCompactBpsDelta(bps: number | null): string {
  if (bps === null) return '—';
  if (bps === 0) return 'Flat';
  return `${bps > 0 ? '+' : ''}${bps}bp`;
}

/**
 * Formats ISO date string (YYYY-MM-DD) to institutional format ("Dec 2, 2026").
 */
export function formatDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * Compact institutional date ("14 Dec 26") to keep dense tables free of horizontal scroll.
 */
export function formatShortDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const mon = date.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  const yy = String(year).slice(-2);
  return `${day} ${mon} ${yy}`;
}

/**
 * Formats ISO date string to month-year group heading ("December 2026").
 */
export function formatMonthYear(isoDate: string): string {
  const [year, month] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, 1));
  return date.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * Returns true if an auction is still awaiting official CBN/DMO clearing results.
 */
export function isPendingAuction(auction: AuctionRecord): boolean {
  return auction.status === 'pending' || auction.tranches.every((t) => t.stopRate === null);
}

/**
 * Computes aggregate totals for an auction record.
 */
export function getAuctionTotals(auction: AuctionRecord) {
  const pending = isPendingAuction(auction);
  const offeredBn = auction.tranches.reduce((sum, t) => sum + t.offeredBn, 0);
  const subscribedBn = pending
    ? null
    : auction.tranches.reduce((sum, t) => sum + (t.subscribedBn ?? 0), 0);
  const competitiveAllottedBn = pending
    ? null
    : auction.tranches.reduce((sum, t) => sum + (t.allottedBn ?? 0), 0);
  const nonCompetitiveBn = auction.tranches.reduce((sum, t) => sum + (t.nonCompetitiveBn ?? 0), 0);
  const totalAllottedBn =
    competitiveAllottedBn === null ? null : competitiveAllottedBn + nonCompetitiveBn;
  const bidToCover =
    subscribedBn !== null && totalAllottedBn !== null && totalAllottedBn > 0
      ? subscribedBn / totalAllottedBn
      : null;

  return {
    pending,
    offeredBn,
    subscribedBn,
    competitiveAllottedBn,
    nonCompetitiveBn,
    totalAllottedBn,
    bidToCover,
  };
}

export function getInstrumentMeta(type: InstrumentType): {
  shortLabel: string;
  fullLabel: string;
  rateTerm: string;
  accentText: string;
  dotColor: string;
} {
  switch (type) {
    case 'NTB':
      return {
        shortLabel: 'NTB',
        fullLabel: 'Nigerian Treasury Bills',
        rateTerm: 'Stop Rate',
        accentText: 'text-emerald-800',
        dotColor: '#047857',
      };
    case 'OMO':
      return {
        shortLabel: 'OMO',
        fullLabel: 'Open Market Operations',
        rateTerm: 'Stop Rate',
        accentText: 'text-amber-800',
        dotColor: '#B45309',
      };
    case 'BOND':
      return {
        shortLabel: 'FGN Bond',
        fullLabel: 'FGN Sovereign Bonds',
        rateTerm: 'Marginal Rate',
        accentText: 'text-blue-900',
        dotColor: '#1E3A8A',
      };
  }
}

/**
 * Formats a concise plain-text analyst summary of a single auction for clipboard copying.
 */
export function buildAuctionClipboardSummary(auction: AuctionRecord): string {
  const totals = getAuctionTotals(auction);
  const meta = getInstrumentMeta(auction.type);
  const subText =
    totals.subscribedBn !== null && totals.bidToCover !== null
      ? `${formatNairaBn(totals.subscribedBn)} (${totals.bidToCover.toFixed(2)}x)`
      : 'Pending';
  const allotText =
    totals.totalAllottedBn !== null ? formatNairaBn(totals.totalAllottedBn) : 'Pending';

  const lines: string[] = [
    `${meta.fullLabel} (${meta.shortLabel}) Auction ${totals.pending ? 'Offer (Results Pending)' : 'Results'} — ${formatDate(auction.auctionDate)}`,
    `Issuer: ${auction.issuer} | Settlement: ${formatDate(auction.settlementDate)}`,
    `Total Offer: ${formatNairaBn(totals.offeredBn)} | Subscriptions: ${subText} | Allotment: ${allotText}`,
    '',
    'Breakdown:',
    ...auction.tranches.map((t: AuctionTranche) => {
      const name = t.securityName ? `${t.securityName} (${t.tenor})` : t.tenor;
      if (t.stopRate === null) {
        return `- ${name} [Mat: ${formatDate(t.maturityDate)}]: Offered ${formatNairaBn(t.offeredBn)} | ${meta.rateTerm}: Pending`;
      }
      const delta = t.rateChangeBps !== null ? ` (${formatBpsDelta(t.rateChangeBps)})` : '';
      const allotStr =
        t.allottedBn !== null ? formatNairaBn(t.allottedBn + (t.nonCompetitiveBn ?? 0)) : 'Pending';
      return `- ${name} [Mat: ${formatDate(t.maturityDate)}]: ${meta.rateTerm} ${t.stopRate.toFixed(2)}%${delta} | Offered ${formatNairaBn(t.offeredBn)} | Allotted ${allotStr}`;
    }),
  ];
  return lines.join('\n');
}

/**
 * Exports filtered auction records to a flat, RFC-4180 CSV file (one row per tranche).
 */
export function exportAuctionsToCsv(auctions: AuctionRecord[]): void {
  const headers = [
    'Auction Date',
    'Settlement Date',
    'Status',
    'Instrument Type',
    'Issuer',
    'Tenor',
    'Security Name',
    'Maturity Date',
    'Offered (NGN Bn)',
    'Subscribed (NGN Bn)',
    'Competitive Allotment (NGN Bn)',
    'Non-Competitive Allotment (NGN Bn)',
    'Bid-to-Cover (x)',
    'Stop / Marginal Rate (%)',
    'Change (bps)',
    'True Yield (%)',
    'Total Issuance (NGN Bn)',
    'Bid Range',
    'MPR (%)',
  ];

  const escapeCell = (value: string | number | null | undefined): string => {
    const str = value === null || value === undefined ? '' : String(value);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows: string[] = [headers.join(',')];

  for (const auction of auctions) {
    const statusLabel = isPendingAuction(auction) ? 'Pending' : 'Published';
    for (const tranche of auction.tranches) {
      const totalAllot =
        tranche.allottedBn !== null
          ? tranche.allottedBn + (tranche.nonCompetitiveBn ?? 0)
          : null;
      const btc =
        tranche.subscribedBn !== null && totalAllot !== null && totalAllot > 0
          ? (tranche.subscribedBn / totalAllot).toFixed(2)
          : '';
      rows.push(
        [
          auction.auctionDate,
          auction.settlementDate,
          statusLabel,
          auction.type,
          auction.issuer,
          tranche.tenor,
          tranche.securityName ?? `${tranche.tenor} ${auction.type}`,
          tranche.maturityDate,
          tranche.offeredBn.toFixed(2),
          tranche.subscribedBn !== null ? tranche.subscribedBn.toFixed(2) : '',
          tranche.allottedBn !== null ? tranche.allottedBn.toFixed(2) : '',
          (tranche.nonCompetitiveBn ?? 0).toFixed(2),
          btc,
          tranche.stopRate !== null
            ? tranche.stopRate.toFixed(auction.type === 'BOND' ? 4 : 2)
            : '',
          tranche.rateChangeBps ?? '',
          auction.type === 'BOND'
            ? ''
            : tranche.secondaryRate !== null
            ? tranche.secondaryRate.toFixed(2)
            : '',
          auction.type === 'BOND'
            ? (() => {
                const totalIssuance =
                  tranche.totalIssuanceBn ?? getBondTotalIssuanceBn(tranche.securityName);
                return totalIssuance !== null ? totalIssuance.toFixed(2) : '';
              })()
            : '',
          tranche.bidRange ?? '',
          auction.mprAtAuction.toFixed(2),
        ]
          .map(escapeCell)
          .join(',')
      );
    }
  }

  const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `nigeria-auction-results-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
