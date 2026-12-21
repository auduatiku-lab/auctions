import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import type { AuctionRecord, InstrumentType } from '../types/auction';
import { getBondTotalIssuanceBn } from '../data/bondIssuance';
import {
  formatBpsDelta,
  formatDate,
  formatNairaBn,
  getInstrumentMeta,
} from '../utils/formatters';

interface CompactAuctionTableProps {
  auctions: AuctionRecord[];
}

type SortKey =
  | 'date'
  | 'type'
  | 'offered'
  | 'subscribed'
  | 'allotted'
  | 'cover'
  | 'rate'
  | 'issuance';
type SortDir = 'asc' | 'desc';

interface FlatRow {
  rowId: string;
  auctionDate: string;
  type: InstrumentType;
  primaryLabel: string;
  subLabel?: string;
  maturityDate: string;
  offeredBn: number;
  subscribedBn: number | null;
  allottedBn: number | null;
  cover: number | null;
  stopRate: number | null;
  rateChangeBps: number | null;
  secondaryRate: number | null;
  totalIssuanceBn: number | null;
}

export function CompactAuctionTable({ auctions }: CompactAuctionTableProps) {
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  const showIssuanceCol = useMemo(
    () => auctions.length > 0 && auctions.every((a) => a.type === 'BOND'),
    [auctions]
  );

  const flatRows = useMemo<FlatRow[]>(() => {
    const rows: FlatRow[] = [];
    for (const auction of auctions) {
      for (const tranche of auction.tranches) {
        const totalAllot =
          tranche.allottedBn !== null
            ? tranche.allottedBn + (tranche.nonCompetitiveBn ?? 0)
            : null;
        rows.push({
          rowId: `${auction.id}-${tranche.tenor}-${tranche.securityName ?? ''}`,
          auctionDate: auction.auctionDate,
          type: auction.type,
          primaryLabel: tranche.securityName ?? tranche.tenor,
          subLabel: tranche.securityName ? tranche.tenor : undefined,
          maturityDate: tranche.maturityDate,
          offeredBn: tranche.offeredBn,
          subscribedBn: tranche.subscribedBn,
          allottedBn: totalAllot,
          cover:
            tranche.subscribedBn !== null && totalAllot !== null && totalAllot > 0
              ? tranche.subscribedBn / totalAllot
              : null,
          stopRate: tranche.stopRate,
          rateChangeBps: tranche.rateChangeBps,
          secondaryRate: tranche.secondaryRate,
          totalIssuanceBn:
            auction.type === 'BOND'
              ? tranche.totalIssuanceBn ?? getBondTotalIssuanceBn(tranche.securityName)
              : null,
        });
      }
    }

    return [...rows].sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'date':
          cmp = a.auctionDate.localeCompare(b.auctionDate);
          break;
        case 'type':
          cmp = a.type.localeCompare(b.type);
          break;
        case 'offered':
          cmp = a.offeredBn - b.offeredBn;
          break;
        case 'subscribed':
          cmp = (a.subscribedBn ?? -1) - (b.subscribedBn ?? -1);
          break;
        case 'allotted':
          cmp = (a.allottedBn ?? -1) - (b.allottedBn ?? -1);
          break;
        case 'cover':
          cmp = (a.cover ?? -1) - (b.cover ?? -1);
          break;
        case 'rate':
          cmp = (a.stopRate ?? -1) - (b.stopRate ?? -1);
          break;
        case 'issuance':
          cmp = (a.totalIssuanceBn ?? -1) - (b.totalIssuanceBn ?? -1);
          break;
      }
      return sortDir === 'desc' ? -cmp : cmp;
    });
  }, [auctions, sortKey, sortDir]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />;
    }
    return sortDir === 'desc' ? (
      <ArrowDown className="w-3 h-3 text-slate-900 shrink-0" aria-hidden="true" />
    ) : (
      <ArrowUp className="w-3 h-3 text-slate-900 shrink-0" aria-hidden="true" />
    );
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600">
              <th scope="col" className="py-2.5 pl-3 sm:pl-4 pr-1.5 whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('date')}
                  className="inline-flex items-center gap-0.5 hover:text-slate-950 cursor-pointer"
                >
                  <span>Date</span>
                  {renderSortIcon('date')}
                </button>
              </th>
              <th scope="col" className="py-2.5 px-1.5 whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('type')}
                  className="inline-flex items-center gap-0.5 hover:text-slate-950 cursor-pointer"
                >
                  <span>Type</span>
                  {renderSortIcon('type')}
                </button>
              </th>
              <th scope="col" className="py-2.5 px-1.5 whitespace-nowrap">
                Security
              </th>
              <th scope="col" className="py-2.5 px-1.5 whitespace-nowrap">
                Maturity
              </th>
              <th scope="col" className="py-2.5 px-1.5 text-right whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('offered')}
                  className="inline-flex items-center justify-end gap-0.5 hover:text-slate-950 cursor-pointer ml-auto"
                >
                  <span>Offered</span>
                  {renderSortIcon('offered')}
                </button>
              </th>
              <th scope="col" className="py-2.5 px-1.5 text-right whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('subscribed')}
                  className="inline-flex items-center justify-end gap-0.5 hover:text-slate-950 cursor-pointer ml-auto"
                >
                  <span>Subscribed</span>
                  {renderSortIcon('subscribed')}
                </button>
              </th>
              <th scope="col" className="py-2.5 px-1.5 text-right whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('allotted')}
                  className="inline-flex items-center justify-end gap-0.5 hover:text-slate-950 cursor-pointer ml-auto"
                >
                  <span>Allotted</span>
                  {renderSortIcon('allotted')}
                </button>
              </th>
              <th scope="col" className="py-2.5 px-1.5 text-right whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('cover')}
                  className="inline-flex items-center justify-end gap-0.5 hover:text-slate-950 cursor-pointer ml-auto"
                >
                  <span>Cover</span>
                  {renderSortIcon('cover')}
                </button>
              </th>
              <th scope="col" className="py-2.5 px-1.5 text-right whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('rate')}
                  className="inline-flex items-center justify-end gap-0.5 hover:text-slate-950 cursor-pointer ml-auto"
                >
                  <span>Rate</span>
                  {renderSortIcon('rate')}
                </button>
              </th>
              <th
                scope="col"
                className={`py-2.5 text-right whitespace-nowrap ${
                  showIssuanceCol ? 'px-1.5' : 'pl-1.5 pr-3 sm:pr-4'
                }`}
              >
                Chg
              </th>
              {showIssuanceCol && (
                <th scope="col" className="py-2.5 pl-1.5 pr-3 sm:pr-4 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('issuance')}
                    className="inline-flex items-center justify-end gap-0.5 hover:text-slate-950 cursor-pointer ml-auto"
                  >
                    <span>Issuance</span>
                    {renderSortIcon('issuance')}
                  </button>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {flatRows.map((row) => {
              const meta = getInstrumentMeta(row.type);
              return (
                <tr
                  key={row.rowId}
                  className="hover:bg-slate-50/80 transition-colors duration-100"
                >
                  <td className="py-2 pl-3 sm:pl-4 pr-1.5 font-mono text-[11px] text-slate-800 tabular-nums whitespace-nowrap">
                    {formatDate(row.auctionDate)}
                  </td>
                  <td className="py-2 px-1.5 whitespace-nowrap">
                    <span className={`text-[11px] font-semibold ${meta.accentText}`}>
                      {meta.shortLabel}
                    </span>
                  </td>
                  <td className="py-2 px-1.5 leading-tight whitespace-nowrap">
                    <div className="font-medium text-slate-900">{row.primaryLabel}</div>
                    {row.subLabel && (
                      <div className="text-[10px] text-slate-500">{row.subLabel}</div>
                    )}
                  </td>
                  <td className="py-2 px-1.5 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                    {formatDate(row.maturityDate)}
                  </td>
                  <td className="py-2 px-1.5 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                    {formatNairaBn(row.offeredBn)}
                  </td>
                  <td className="py-2 px-1.5 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                    {row.subscribedBn !== null ? (
                      formatNairaBn(row.subscribedBn)
                    ) : (
                      <span className="text-slate-400 font-sans text-[11px]">Pending</span>
                    )}
                  </td>
                  <td className="py-2 px-1.5 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                    {row.allottedBn !== null ? (
                      formatNairaBn(row.allottedBn)
                    ) : (
                      <span className="text-slate-400 font-sans text-[11px] font-normal">Pending</span>
                    )}
                  </td>
                  <td className="py-2 px-1.5 text-right font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                    {row.cover !== null ? `${row.cover.toFixed(2)}x` : '—'}
                  </td>
                  <td className="py-2 px-1.5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                    {row.stopRate !== null ? (
                      `${row.stopRate.toFixed(2)}%`
                    ) : (
                      <span className="text-amber-800 font-sans text-[11px] font-medium">Pending</span>
                    )}
                  </td>
                  <td
                    className={`py-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap ${
                      showIssuanceCol ? 'px-1.5' : 'pl-1.5 pr-3 sm:pr-4'
                    }`}
                  >
                    <span
                      className={
                        row.rateChangeBps === null
                          ? 'text-slate-400'
                          : row.rateChangeBps > 0
                          ? 'text-rose-700 font-medium'
                          : row.rateChangeBps < 0
                          ? 'text-emerald-700 font-medium'
                          : 'text-slate-500'
                      }
                    >
                      {formatBpsDelta(row.rateChangeBps)}
                    </span>
                  </td>
                  {showIssuanceCol && (
                    <td className="py-2 pl-1.5 pr-3 sm:pr-4 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      {row.totalIssuanceBn !== null ? formatNairaBn(row.totalIssuanceBn) : '—'}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
