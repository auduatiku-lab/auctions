import { useMemo, useState } from 'react';
import type { AuctionRecord, InstrumentType } from '../types/auction';
import { formatDate } from '../utils/formatters';

interface RateTrendsChartProps {
  auctions: AuctionRecord[];
  onSelectAuction: (auctionId: string, type: InstrumentType) => void;
}

interface DataPoint {
  auctionId: string;
  type: InstrumentType;
  date: string;
  timestamp: number;
  rate: number;
  label: string;
}

const SERIES_META: Record<
  InstrumentType,
  { name: string; color: string; description: string }
> = {
  NTB: {
    name: 'NTB 364-Day',
    color: '#047857',
    description: '1-Year Treasury Bill stop rate',
  },
  OMO: {
    name: 'OMO Benchmark',
    color: '#B45309',
    description: 'Longest tenor OMO stop rate',
  },
  BOND: {
    name: 'FGN Bond',
    color: '#1E3A8A',
    description: 'Longest tenor bond marginal rate',
  },
};

export function RateTrendsChart({ auctions, onSelectAuction }: RateTrendsChartProps) {
  const [visibleSeries, setVisibleSeries] = useState<Record<InstrumentType, boolean>>({
    NTB: true,
    OMO: true,
    BOND: true,
  });
  const [hoveredPoint, setHoveredPoint] = useState<DataPoint | null>(null);

  const seriesData = useMemo(() => {
    const grouped: Record<InstrumentType, DataPoint[]> = {
      NTB: [],
      OMO: [],
      BOND: [],
    };

    // Sort oldest -> newest for chronological x-axis
    const chronological = [...auctions].sort((a, b) =>
      a.auctionDate.localeCompare(b.auctionDate)
    );

    for (const auction of chronological) {
      if (auction.tranches.length === 0) continue;

      let chosen = auction.tranches[auction.tranches.length - 1];
      if (auction.type === 'NTB') {
        chosen =
          auction.tranches.find((t) => t.tenor === '364-Day') ??
          auction.tranches[auction.tranches.length - 1];
      }

      if (chosen.stopRate === null) continue;

      const [y, m, d] = auction.auctionDate.split('-').map(Number);
      grouped[auction.type].push({
        auctionId: auction.id,
        type: auction.type,
        date: auction.auctionDate,
        timestamp: Date.UTC(y, m - 1, d),
        rate: chosen.stopRate,
        label: chosen.securityName ? `${chosen.securityName} (${chosen.tenor})` : chosen.tenor,
      });
    }

    return grouped;
  }, [auctions]);

  const activePoints = useMemo(() => {
    return (['NTB', 'OMO', 'BOND'] as InstrumentType[]).flatMap((t) =>
      visibleSeries[t] ? seriesData[t] : []
    );
  }, [seriesData, visibleSeries]);

  const toggleSeries = (type: InstrumentType) => {
    setVisibleSeries((prev) => {
      const next = { ...prev, [type]: !prev[type] };
      if (!next.NTB && !next.OMO && !next.BOND) {
        return prev;
      }
      return next;
    });
  };

  // Chart coordinate system
  const width = 960;
  const height = 240;
  const padLeft = 48;
  const padRight = 24;
  const padTop = 20;
  const padBottom = 34;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const minTime =
    activePoints.length > 0
      ? Math.min(...activePoints.map((p) => p.timestamp))
      : Date.UTC(2025, 6, 1);
  const maxTime =
    activePoints.length > 0
      ? Math.max(...activePoints.map((p) => p.timestamp))
      : Date.UTC(2026, 11, 9);
  const timeSpan = Math.max(maxTime - minTime, 86400000);

  const rawMinRate =
    activePoints.length > 0 ? Math.min(...activePoints.map((p) => p.rate)) : 15;
  const rawMaxRate =
    activePoints.length > 0 ? Math.max(...activePoints.map((p) => p.rate)) : 20;
  const minRate = Math.max(0, Math.floor(rawMinRate - 0.5));
  const maxRate = Math.ceil(rawMaxRate + 0.5);
  const rateSpan = Math.max(maxRate - minRate, 2);

  const yTicks = useMemo(() => {
    const step = rateSpan > 12 ? 3 : rateSpan > 6 ? 2 : 1;
    const ticks: number[] = [];
    for (let v = minRate; v <= maxRate; v += step) {
      ticks.push(v);
    }
    if (ticks[ticks.length - 1] !== maxRate) {
      ticks.push(maxRate);
    }
    return ticks;
  }, [minRate, maxRate, rateSpan]);

  const xScale = (ts: number) => padLeft + ((ts - minTime) / timeSpan) * innerW;
  const yScale = (rate: number) => {
    const clamped = Math.max(minRate, Math.min(maxRate, rate));
    return padTop + ((maxRate - clamped) / rateSpan) * innerH;
  };

  const xTicks = useMemo(() => {
    const count = 6;
    const ticks: Array<{ x: number; label: string }> = [];
    for (let i = 0; i < count; i++) {
      const ts = minTime + (timeSpan * i) / (count - 1);
      const d = new Date(ts);
      const label = d.toLocaleDateString('en-US', {
        month: 'short',
        year: '2-digit',
        timeZone: 'UTC',
      });
      ticks.push({ x: xScale(ts), label });
    }
    return ticks;
  }, [minTime, timeSpan]);

  const dateSpanLabel = useMemo(() => {
    if (activePoints.length === 0) return '2024 – 2026';
    const fmt = (ts: number) =>
      new Date(ts).toLocaleDateString('en-US', {
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      });
    return `${fmt(minTime)} – ${fmt(maxTime)}`;
  }, [activePoints.length, minTime, maxTime]);

  return (
    <section
      id="rate-trends"
      aria-labelledby="rate-trends-heading"
      className="bg-white border border-slate-200 rounded-lg p-5 scroll-mt-24"
    >
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-4 border-b border-slate-100">
        <div>
          <h2
            id="rate-trends-heading"
            className="font-display text-base font-semibold text-slate-900"
          >
            Primary Market Clearing Rate Trajectory
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Stop and marginal rates across {dateSpanLabel}. Click any point to jump to its auction sheet.
          </p>
        </div>

        {/* Series Toggles */}
        <div className="flex flex-wrap items-center gap-2">
          {(['NTB', 'OMO', 'BOND'] as InstrumentType[]).map((type) => {
            const meta = SERIES_META[type];
            const active = visibleSeries[type];
            return (
              <button
                key={type}
                type="button"
                onClick={() => toggleSeries(type)}
                aria-pressed={active}
                className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 ${
                  active
                    ? 'bg-slate-50 border-slate-300 text-slate-900'
                    : 'bg-white border-slate-200 text-slate-400 hover:text-slate-600'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="w-2.5 h-0.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: active ? meta.color : '#CBD5E1',
                  }}
                />
                <span>{meta.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Fixed-height Readout Bar (Zero layout shift on hover) */}
      <div className="h-9 flex items-center justify-between text-xs border-b border-slate-100">
        {hoveredPoint ? (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span
              className="font-semibold"
              style={{ color: SERIES_META[hoveredPoint.type].color }}
            >
              {SERIES_META[hoveredPoint.type].name}
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="font-mono text-slate-700 tabular-nums">
              {formatDate(hoveredPoint.date)}
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="text-slate-600">{hoveredPoint.label}</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              {hoveredPoint.rate.toFixed(2)}%
            </span>
          </div>
        ) : (
          <span className="text-slate-400">
            Hover over a data point to inspect clearing rate and instrument details.
          </span>
        )}
      </div>

      {/* Responsive SVG Plot */}
      <div className="mt-3 w-full">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto select-none"
          role="img"
          aria-label="Line chart of NTB, OMO, and FGN Bond primary market clearing rates from July 2025 to December 2026"
        >
          {/* Horizontal gridlines & Y-axis labels */}
          {yTicks.map((tick) => {
            const y = yScale(tick);
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="#E2E8F0"
                  strokeWidth={1}
                  strokeDasharray={tick === 15 ? undefined : '3 3'}
                />
                <text
                  x={padLeft - 10}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-500 text-[11px] font-mono"
                >
                  {tick.toFixed(0)}%
                </text>
              </g>
            );
          })}

          {/* X-axis tick labels */}
          {xTicks.map((tick, idx) => (
            <text
              key={`${tick.label}-${idx}`}
              x={tick.x}
              y={height - 10}
              textAnchor={
                idx === 0 ? 'start' : idx === xTicks.length - 1 ? 'end' : 'middle'
              }
              className="fill-slate-500 text-[11px] font-mono"
            >
              {tick.label}
            </text>
          ))}

          {/* Series polylines */}
          {(['BOND', 'OMO', 'NTB'] as InstrumentType[]).map((type) => {
            if (!visibleSeries[type]) return null;
            const pts = seriesData[type];
            if (pts.length < 2) return null;
            const d = pts
              .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xScale(p.timestamp)} ${yScale(p.rate)}`)
              .join(' ');
            return (
              <path
                key={`line-${type}`}
                d={d}
                fill="none"
                stroke={SERIES_META[type].color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            );
          })}

          {/* Interactive Data Points */}
          {(['BOND', 'OMO', 'NTB'] as InstrumentType[]).map((type) => {
            if (!visibleSeries[type]) return null;
            const pts = seriesData[type];
            const color = SERIES_META[type].color;
            return pts.map((pt) => {
              const cx = xScale(pt.timestamp);
              const cy = yScale(pt.rate);
              const isHovered = hoveredPoint?.auctionId === pt.auctionId;
              return (
                <g
                  key={`pt-${pt.auctionId}`}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredPoint(pt)}
                  onMouseLeave={() => setHoveredPoint(null)}
                  onClick={() => onSelectAuction(pt.auctionId, pt.type)}
                >
                  {/* Generous invisible hit area */}
                  <circle cx={cx} cy={cy} r={11} fill="transparent" />
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isHovered ? 5.5 : 3.5}
                    fill={isHovered ? color : '#FFFFFF'}
                    stroke={color}
                    strokeWidth={2}
                  />
                </g>
              );
            });
          })}
        </svg>
      </div>
    </section>
  );
}
