import type { AuctionRecord } from '../types/auction.ts';

/**
 * Verified cumulative total issuance (amount outstanding, in NGN Billions) for active FGN Sovereign Bonds
 * anchored as of November 30, 2026 (immediately following the Nov 16, 2026 DMO bond auction).
 * Any published DMO auction occurring AFTER this baseline date (e.g., Dec 14, 2026 and all future auctions)
 * is automatically added to these balances, and earlier auctions roll backward so every card displays
 * accurate post-auction total issuance.
 */
export const BOND_ISSUANCE_BASELINE_DATE = '2026-11-30';

export const FGN_BOND_TOTAL_ISSUANCE_BN: Record<string, number> = {
  '21.00% FGN MAR 2028': 771.23,
  '19.30% FGN APR 2029': 1225.85,
  '17.945% FGN AUG 2030': 930.16,
  '18.50% FGN FEB 2031': 3128.93,
  '17.95% FGN JUN 2032': 2290.46,
  '19.89% FGN MAY 2033': 3730.57,
  '19.00% FGN FEB 2034': 2787.7,
  '22.60% FGN JAN 2035': 1287.38,
  '16.79% FGN SEP 2036': 2069.94,
  '16.2499% FGN APR 2037': 3385.95,
  '15.45% FGN JUN 2038': 3480.02,
};

function normalizeSecurityKey(name: string): string {
  return name.replace(/\s+/g, ' ').trim().toUpperCase();
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

const NORMALIZED_ISSUANCE_MAP: Record<string, number> = Object.fromEntries(
  Object.entries(FGN_BOND_TOTAL_ISSUANCE_BN).map(([key, value]) => [
    normalizeSecurityKey(key),
    value,
  ])
);

export function getBondTotalIssuanceBn(securityName?: string): number | null {
  if (!securityName) return null;
  const normalized = normalizeSecurityKey(securityName);
  const direct = NORMALIZED_ISSUANCE_MAP[normalized];
  return typeof direct === 'number' ? direct : null;
}

/**
 * Computes post-auction cumulative total issuance (in NGN Billions) for every FGN Bond tranche
 * across a list of auctions:
 * - Auctions after BOND_ISSUANCE_BASELINE_DATE roll forward by adding competitive + non-competitive allotments.
 * - Auctions on or before BOND_ISSUANCE_BASELINE_DATE roll backward from the verified baseline.
 * - Brand-new bonds not in the baseline map accumulate directly from their initial issuance onward.
 */
export function applyDynamicBondTotalIssuance(auctions: AuctionRecord[]): AuctionRecord[] {
  // Collect references to every bond tranche grouped by normalized security name
  interface TrancheRef {
    auctionDate: string;
    isPending: boolean;
    allottedTotalBn: number;
    recordIdx: number;
    trancheIdx: number;
  }

  const bySecurity = new Map<string, TrancheRef[]>();

  auctions.forEach((rec, recordIdx) => {
    if (rec.type !== 'BOND') return;
    const isPending =
      rec.status === 'pending' || rec.tranches.every((t) => t.stopRate === null);
    rec.tranches.forEach((tranche, trancheIdx) => {
      if (!tranche.securityName) return;
      const key = normalizeSecurityKey(tranche.securityName);
      const allottedTotalBn = isPending
        ? 0
        : round2((tranche.allottedBn ?? 0) + (tranche.nonCompetitiveBn ?? 0));
      const list = bySecurity.get(key) ?? [];
      list.push({
        auctionDate: rec.auctionDate,
        isPending,
        allottedTotalBn,
        recordIdx,
        trancheIdx,
      });
      bySecurity.set(key, list);
    });
  });

  // Computed map: `${recordIdx}:${trancheIdx}` -> totalIssuanceBn
  const computed = new Map<string, number | null>();

  for (const [key, refs] of bySecurity.entries()) {
    refs.sort((a, b) => a.auctionDate.localeCompare(b.auctionDate));
    const baseline = NORMALIZED_ISSUANCE_MAP[key];

    if (typeof baseline === 'number') {
      const preOrAt = refs.filter((r) => r.auctionDate <= BOND_ISSUANCE_BASELINE_DATE);
      const post = refs.filter((r) => r.auctionDate > BOND_ISSUANCE_BASELINE_DATE);

      // Walk backward from the verified baseline for auctions on/before baseline date
      let backRunning = baseline;
      for (let i = preOrAt.length - 1; i >= 0; i--) {
        const ref = preOrAt[i];
        computed.set(`${ref.recordIdx}:${ref.trancheIdx}`, round2(backRunning));
        if (!ref.isPending && ref.allottedTotalBn > 0) {
          backRunning = Math.max(0, round2(backRunning - ref.allottedTotalBn));
        }
      }

      // Walk forward from the verified baseline for auctions after baseline date
      let fwdRunning = baseline;
      for (const ref of post) {
        if (!ref.isPending && ref.allottedTotalBn > 0) {
          fwdRunning = round2(fwdRunning + ref.allottedTotalBn);
        }
        computed.set(`${ref.recordIdx}:${ref.trancheIdx}`, round2(fwdRunning));
      }
    } else {
      // Brand-new bond not yet in the baseline table: accumulate from initial issuance
      let running = 0;
      for (const ref of refs) {
        if (!ref.isPending && ref.allottedTotalBn > 0) {
          running = round2(running + ref.allottedTotalBn);
        }
        computed.set(
          `${ref.recordIdx}:${ref.trancheIdx}`,
          running > 0 ? round2(running) : null
        );
      }
    }
  }

  return auctions.map((rec, recordIdx) => {
    if (rec.type !== 'BOND') return rec;
    return {
      ...rec,
      tranches: rec.tranches.map((tranche, trancheIdx) => {
        const val = computed.get(`${recordIdx}:${trancheIdx}`);
        if (val === undefined) return tranche;
        return {
          ...tranche,
          totalIssuanceBn: val,
        };
      }),
    };
  });
}
