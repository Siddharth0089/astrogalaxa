import { useState } from "react";

type TimelinePoint = {
  date: string;
  signups: number;
  readings: number;
  messages: number;
  purchases: number;
};

export function TrendChart({ data }: { data: TimelinePoint[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [series, setSeries] = useState<{
    signups: boolean;
    readings: boolean;
    messages: boolean;
    purchases: boolean;
  }>({
    signups: true,
    readings: true,
    messages: true,
    purchases: true,
  });

  if (data.length === 0) {
    return <p className="muted">No timeline activity recorded yet.</p>;
  }

  const width = 760;
  const height = 220;
  const padL = 36;
  const padR = 14;
  const padT = 16;
  const padB = 28;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const activeValues = data.flatMap((d) => [
    series.signups ? d.signups : 0,
    series.readings ? d.readings : 0,
    series.messages ? d.messages : 0,
    series.purchases ? d.purchases : 0,
  ]);
  const maxVal = Math.max(4, ...activeValues);

  const getX = (i: number) =>
    data.length <= 1 ? padL + innerW / 2 : padL + (i / (data.length - 1)) * innerW;
  const getY = (val: number) => padT + innerH - (val / maxVal) * innerH;

  const buildPath = (key: keyof TimelinePoint) =>
    data
      .map((point, idx) => `${idx === 0 ? "M" : "L"}${getX(idx).toFixed(1)},${getY(Number(point[key])).toFixed(1)}`)
      .join(" ");

  const activePoint = hoverIdx !== null ? data[hoverIdx] : data[data.length - 1];

  const legend: { key: keyof typeof series; label: string; color: string }[] = [
    { key: "signups", label: "Signups", color: "#7ab8ff" },
    { key: "readings", label: "Tarot", color: "#e8b64c" },
    { key: "messages", label: "Messages", color: "#7fe0a8" },
    { key: "purchases", label: "Purchases", color: "#f5b95f" },
  ];

  return (
    <div className="stack">
      <div className="row-between">
        <div className="row-gap">
          {legend.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setSeries((prev) => ({ ...prev, [item.key]: !prev[item.key] }))}
              className="btn btn-sm"
              style={{
                borderColor: series[item.key] ? item.color : undefined,
                opacity: series[item.key] ? 1 : 0.45,
              }}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  background: item.color,
                  display: "inline-block",
                }}
              />
              {item.label}
            </button>
          ))}
        </div>

        {activePoint && (
          <div className="mono subtle" style={{ fontSize: 12 }}>
            {activePoint.date} · Signups: {activePoint.signups} · Tarot: {activePoint.readings} · Msgs:{" "}
            {activePoint.messages} · Play: {activePoint.purchases}
          </div>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: "100%", height: "auto", overflow: "visible" }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((step) => {
          const y = padT + innerH * (1 - step);
          const tick = Math.round(maxVal * step);
          return (
            <g key={step}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="rgba(255,255,255,0.08)"
                strokeDasharray="3 3"
              />
              <text x={4} y={y + 4} fill="#848096" fontSize="10.5">
                {tick}
              </text>
            </g>
          );
        })}

        {series.messages && (
          <path d={buildPath("messages")} fill="none" stroke="#7fe0a8" strokeWidth="2.2" />
        )}
        {series.readings && (
          <path d={buildPath("readings")} fill="none" stroke="#e8b64c" strokeWidth="2.2" />
        )}
        {series.signups && (
          <path d={buildPath("signups")} fill="none" stroke="#7ab8ff" strokeWidth="2.2" />
        )}
        {series.purchases && (
          <path d={buildPath("purchases")} fill="none" stroke="#f5b95f" strokeWidth="2" strokeDasharray="4 3" />
        )}

        {data.map((d, idx) => {
          const x = getX(idx);
          const showLabel = idx === 0 || idx === data.length - 1 || idx % Math.ceil(data.length / 6) === 0;
          return (
            <g key={d.date}>
              {showLabel && (
                <text x={x} y={height - 6} textAnchor="middle" fill="#848096" fontSize="10.5">
                  {d.date.slice(5)}
                </text>
              )}
              <rect
                x={x - innerW / Math.max(data.length * 2, 2)}
                y={padT}
                width={innerW / Math.max(data.length, 1)}
                height={innerH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(idx)}
              />
              {hoverIdx === idx && (
                <line
                  x1={x}
                  y1={padT}
                  x2={x}
                  y2={padT + innerH}
                  stroke="rgba(232,182,76,0.45)"
                  strokeWidth="1"
                />
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function HorizontalBars({
  items,
  color = "var(--gold)",
}: {
  items: { label: string; value: number }[];
  color?: string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  if (items.length === 0) {
    return <p className="muted">No records available yet.</p>;
  }
  return (
    <div className="stack" style={{ gap: 8 }}>
      {items.map((item) => {
        const pct = Math.max(4, Math.round((item.value / max) * 100));
        return (
          <div key={item.label} style={{ display: "grid", gridTemplateColumns: "110px 1fr 44px", alignItems: "center", gap: 10 }}>
            <span className="subtle" style={{ fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {item.label}
            </span>
            <div style={{ height: 8, background: "rgba(255,255,255,0.08)", borderRadius: 99, overflow: "hidden" }}>
              <div style={{ width: `${pct}%`, height: "100%", background: color, borderRadius: 99 }} />
            </div>
            <span className="mono" style={{ textAlign: "right", color: "var(--text-secondary)" }}>
              {item.value}
            </span>
          </div>
        );
      })}
    </div>
  );
}
