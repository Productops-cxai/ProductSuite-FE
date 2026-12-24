import { useState } from "react";

const COLORS = ["#2563eb", "#0d9488", "#d97706", "#e11d48", "#7c3aed"];

export function SubjectTrendChart({
  series,
  emptyLabel = "No trend data for this selection.",
}: {
  series: { label: string; points: { date: string; value: number }[] }[];
  emptyLabel?: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const drawn = series.filter((item) => item.points.length > 0);
  if (!drawn.length) {
    return <p className="py-4 text-center text-[13px] text-slate-500 dark:text-slate-400">{emptyLabel}</p>;
  }
  const width = 640;
  const height = 180;
  const pad = { l: 36, r: 12, t: 12, b: 28 };
  const dates = drawn[0]!.points.map((point) => point.date);
  const max = Math.max(1, ...drawn.flatMap((item) => item.points.map((point) => point.value)));
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const xAt = (index: number) =>
    pad.l + (dates.length <= 1 ? innerW / 2 : (index / (dates.length - 1)) * innerW);
  const yAt = (value: number) => pad.t + innerH - (value / max) * innerH;

  return (
    <div>
      <div className="relative">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full"
        role="img"
        aria-label={`${drawn.map((item) => item.label).join(", ")} by date`}
        onMouseMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const x = ((event.clientX - box.left) / box.width) * width;
          const ratio = dates.length <= 1 ? 0 : (x - pad.l) / innerW;
          setActive(Math.min(dates.length - 1, Math.max(0, Math.round(ratio * (dates.length - 1)))));
        }}
        onMouseLeave={() => setActive(null)}
      >
        <line
          x1={pad.l}
          y1={pad.t + innerH}
          x2={width - pad.r}
          y2={pad.t + innerH}
          className="stroke-slate-200 dark:stroke-slate-700"
        />
        <text x={4} y={pad.t + 8} className="fill-slate-400 text-[10px]">
          {max}
        </text>
        {drawn.map((item, seriesIndex) => {
          const d = item.points
            .map((point, index) => `${index === 0 ? "M" : "L"} ${xAt(index)} ${yAt(point.value)}`)
            .join(" ");
          return (
            <path
              key={item.label}
              d={d}
              fill="none"
              stroke={COLORS[seriesIndex % COLORS.length]}
              strokeWidth="2"
            />
          );
        })}
        {drawn.map((item, seriesIndex) =>
          item.points.length === 1 ? (
            <circle key={`dot-${item.label}`} cx={xAt(0)} cy={yAt(item.points[0]!.value)} r="3" fill={COLORS[seriesIndex % COLORS.length]} />
          ) : null,
        )}
        {active != null && dates[active] ? (
          <g pointerEvents="none">
            <line x1={xAt(active)} x2={xAt(active)} y1={pad.t} y2={pad.t + innerH} className="stroke-slate-300 dark:stroke-slate-600" />
            {drawn.map((item, seriesIndex) =>
              item.points[active] ? (
                <circle key={item.label} cx={xAt(active)} cy={yAt(item.points[active]!.value)} r="3.5" fill={COLORS[seriesIndex % COLORS.length]} />
              ) : null,
            )}
          </g>
        ) : null}
        {dates.map((date, index) =>
          dates.length > 12 && index % Math.ceil(dates.length / 6) !== 0 ? null : (
            <text
              key={date}
              x={xAt(index)}
              y={height - 8}
              textAnchor="middle"
              className="fill-slate-400 text-[9px]"
            >
              {date.slice(5)}
            </text>
          ),
        )}
      </svg>
      {active != null && dates[active] ? (
        <div
          className={`pointer-events-none absolute top-1 z-10 rounded-md border border-border bg-popover px-2.5 py-2 text-[11px] text-foreground shadow-lg ${
            active > (dates.length - 1) / 2 ? "-translate-x-[calc(100%+8px)]" : "translate-x-2"
          }`}
          style={{ left: `${(xAt(active) / width) * 100}%` }}
        >
          <p className="font-semibold">{dates[active]}</p>
          {drawn.map((item, seriesIndex) => (
            <p key={item.label} className="mt-0.5 flex items-center gap-1.5 whitespace-nowrap">
              <span className="inline-block size-2 rounded-full" style={{ background: COLORS[seriesIndex % COLORS.length] }} />
              {item.label}: <span className="tabular font-semibold">{item.points[active]?.value ?? 0}</span>
            </p>
          ))}
        </div>
      ) : null}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
        {drawn.map((item, index) => (
          <li key={item.label} className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
            <span
              className="inline-block size-2 rounded-full"
              style={{ background: COLORS[index % COLORS.length] }}
            />
            {item.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
