import { useState } from "react";

export function KpiSparkline({
  data,
  color = "var(--p-color-bg-fill-brand)",
  id = "spark",
}: {
  data: number[];
  color?: string;
  id?: string;
}) {
  const safe = data.length >= 2 ? data : [0, ...data, 1];
  const max = Math.max(...safe, 1);
  const min = Math.min(...safe, 0);
  const range = Math.max(1, max - min);
  const w = 96;
  const h = 34;

  const points = safe.map((v, i) => {
    const x = (i / (safe.length - 1)) * w;
    const y = h - 4 - ((v - min) / range) * (h - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const linePath = `M ${points.join(" L ")}`;
  const areaPath = `${linePath} L ${w},${h} L 0,${h} Z`;

  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      aria-hidden="true"
      style={{ overflow: "visible", flexShrink: 0 }}
    >
      <defs>
        <linearGradient id={`grad-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.22" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#grad-${id})`} />
      <path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CacheHitRing({
  percent,
  color = "var(--p-color-bg-fill-brand)",
  size = 44,
}: {
  percent: number;
  color?: string;
  size?: number;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const stroke = 4.5;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (clamped / 100) * circ;

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" style={{ flexShrink: 0 }}>
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--p-color-border)"
        strokeWidth={stroke}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeDasharray={circ}
        strokeDashoffset={offset}
        strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
}

export interface ActivityPoint {
  label: string;
  total: number;
  cached: number;
}

export function ActivityAreaChart({
  points,
}: {
  points: ActivityPoint[];
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const safe =
    points.length >= 2
      ? points
      : [
          { label: "Day 1", total: 0, cached: 0 },
          { label: "Today", total: 1, cached: 0 },
        ];

  const w = 560;
  const h = 190;
  const padX = 10;
  const padY = 18;
  const innerW = w - padX * 2;
  const innerH = h - padY * 2;
  const maxVal = Math.max(...safe.map((p) => p.total), 4);

  const coords = (key: "total" | "cached") =>
    safe.map((p, i) => {
      const x = padX + (i / (safe.length - 1)) * innerW;
      const y = padY + innerH - (p[key] / maxVal) * innerH;
      return { x, y, val: p[key] };
    });

  const totalCoords = coords("total");
  const cachedCoords = coords("cached");

  const toLine = (pts: Array<{ x: number; y: number }>) =>
    `M ${pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" L ")}`;

  const toArea = (pts: Array<{ x: number; y: number }>) =>
    `${toLine(pts)} L ${pts[pts.length - 1].x.toFixed(1)},${(padY + innerH).toFixed(1)} L ${pts[0].x.toFixed(1)},${(padY + innerH).toFixed(1)} Z`;

  const activePoint = hoverIdx !== null ? safe[hoverIdx] : null;
  const activeCoord = hoverIdx !== null ? totalCoords[hoverIdx] : null;

  return (
    <div style={{ position: "relative", width: "100%" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px", flexWrap: "wrap", gap: "8px" }}>
        <div style={{ display: "flex", gap: "14px", fontSize: "12px", color: "var(--p-color-text-secondary)" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
            <span style={{ width: "8px", height: "8px", borderRadius: "999px", background: "var(--p-color-bg-fill-brand)" }} />
            Total Questions
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
            <span style={{ width: "8px", height: "8px", borderRadius: "999px", background: "var(--p-color-text)" }} />
            Instant Cached ($0 AI)
          </span>
        </div>
        {activePoint && (
          <div className="gimik-pill-badge is-indigo" style={{ fontVariantNumeric: "tabular-nums" }}>
            {activePoint.label}: {activePoint.total} total · {activePoint.cached} cached
          </div>
        )}
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        style={{ width: "100%", height: "auto", display: "block", overflow: "visible" }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id="gimik-total-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--p-color-bg-fill-brand)" stopOpacity="0.2" />
            <stop offset="100%" stopColor="var(--p-color-bg-fill-brand)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="gimik-cached-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--p-color-text)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--p-color-text)" stopOpacity="0" />
          </linearGradient>
        </defs>

        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padY + innerH * (1 - t);
          return (
            <line
              key={t}
              x1={padX}
              x2={w - padX}
              y1={y}
              y2={y}
              stroke="var(--p-color-border)"
              strokeDasharray={t === 0 ? undefined : "3 3"}
              strokeWidth="1"
            />
          );
        })}

        <path d={toArea(totalCoords)} fill="url(#gimik-total-grad)" />
        <path d={toLine(totalCoords)} fill="none" stroke="var(--p-color-bg-fill-brand)" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />

        <path d={toArea(cachedCoords)} fill="url(#gimik-cached-grad)" />
        <path d={toLine(cachedCoords)} fill="none" stroke="var(--p-color-text)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />

        {activeCoord && (
          <>
            <line
              x1={activeCoord.x}
              x2={activeCoord.x}
              y1={padY}
              y2={padY + innerH}
              stroke="var(--p-color-text-disabled)"
              strokeDasharray="2 2"
              strokeWidth="1"
            />
            <circle cx={activeCoord.x} cy={activeCoord.y} r="4.5" fill="var(--p-color-bg-fill-brand)" stroke="var(--p-color-bg-surface)" strokeWidth="2" />
          </>
        )}

        {totalCoords.map((pt, idx) => (
          <rect
            key={idx}
            x={pt.x - innerW / safe.length / 2}
            y={0}
            width={Math.max(12, innerW / safe.length)}
            height={h}
            fill="transparent"
            onMouseEnter={() => setHoverIdx(idx)}
          />
        ))}
      </svg>

      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "var(--p-color-text-disabled)", marginTop: "4px" }}>
        <span>{safe[0]?.label}</span>
        <span>{safe[Math.floor(safe.length / 2)]?.label}</span>
        <span>{safe[safe.length - 1]?.label}</span>
      </div>
    </div>
  );
}

export function ConversionFunnelBar({
  steps,
}: {
  steps: Array<{ label: string; value: number; color: string }>;
}) {
  const max = Math.max(...steps.map((s) => s.value), 1);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      {steps.map((step, i) => {
        const pctOfMax = Math.max(4, Math.round((step.value / max) * 100));
        const prev = i > 0 ? steps[i - 1].value : null;
        const conv =
          prev && prev > 0 ? Math.min(100, Math.round((step.value / prev) * 100)) : null;

        return (
          <div key={step.label} style={{ display: "grid", gridTemplateColumns: "150px 1fr 90px", alignItems: "center", gap: "12px" }}>
            <div style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--p-color-text)" }}>
              {step.label}
            </div>
            <div style={{ height: "10px", background: "var(--p-color-bg-surface-secondary)", borderRadius: "999px", overflow: "hidden" }}>
              <div
                style={{
                  height: "100%",
                  width: `${pctOfMax}%`,
                  background: step.color,
                  borderRadius: "999px",
                  transition: "width 0.3s ease",
                }}
              />
            </div>
            <div style={{ textAlign: "right", fontSize: "12.5px", fontWeight: 700, color: "var(--p-color-text)", fontVariantNumeric: "tabular-nums" }}>
              {step.value.toLocaleString()}
              {conv !== null && (
                <span style={{ fontSize: "11px", fontWeight: 500, color: "var(--p-color-text-secondary)", marginLeft: "4px" }}>
                  ({conv}%)
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
