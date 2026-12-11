"use client";

import AnimatedNumber from "../stack/AnimatedNumber";
import { fmtCost, fmtFull, fmtPercent, fmtTokens } from "../stack/format";

/**
 * KpiBand — lima angka yang menjawab "berapa" sebelum menggulir.
 *
 * Satu tile menjadi basis yang dipilih operator (biaya atau token); sisanya
 * tetap angka pendukung yang sama. Sparkline memakai seri chart periode ini,
 * jadi bentuknya selalu berasal dari data yang sama dengan grafik besar di
 * bawah — bukan dekorasi acak.
 */

function Spark({ points, color = "var(--color-primary)", height = 28 }) {
  const values = (points || []).map((p) => Number(p) || 0);
  if (values.length < 2) {
    return <div style={{ height }} aria-hidden="true" />;
  }
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || max || 1;
  const w = 100;
  const step = w / (values.length - 1);
  const d = values
    .map((v, i) => {
      const x = i * step;
      const y = height - 3 - ((v - min) / span) * (height - 6);
      return `${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(" ");
  const area = `${d} L${w},${height} L0,${height} Z`;

  return (
    <svg
      viewBox={`0 0 ${w} ${height}`}
      preserveAspectRatio="none"
      className="w-full"
      style={{ height }}
      aria-hidden="true"
      focusable="false"
    >
      <path d={area} fill={color} opacity="0.10" />
      <path d={d} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Tile({ label, unit, value, format, sub, spark, accent = false, className = "" }) {
  return (
    <div
      className={`relative flex min-w-0 flex-col gap-1.5 rounded-2xl border bg-surface px-3.5 pb-2.5 pt-3 ${className} ${
        accent ? "border-primary/35" : "border-border"
      }`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-muted">
          {label}
        </span>
        {unit && <span className="text-[10px] uppercase tracking-wide text-text-muted/70">{unit}</span>}
      </div>
      <div className="flex items-baseline gap-1.5">
        <AnimatedNumber
          value={Number(value) || 0}
          format={format}
          className={`text-[26px] font-semibold leading-none tabular-nums ${
            accent ? "text-primary" : "text-text-main"
          }`}
        />
      </div>
      <p className="truncate text-[11px] leading-4 text-text-muted" title={sub}>
        {sub}
      </p>
      <div className="mt-auto -mb-0.5">
        <Spark points={spark} color={accent ? "var(--color-primary)" : "var(--color-text-muted)"} />
      </div>
    </div>
  );
}

export default function KpiBand({ stats, chart, metric }) {
  const s = stats || {};
  const requests = s.totalRequests || 0;
  const prompt = s.totalPromptTokens || 0;
  const completion = s.totalCompletionTokens || 0;
  const cached = s.totalCachedTokens || 0;
  const cost = s.totalCost || 0;
  const totalTokens = prompt + completion;

  const cacheRatio = prompt > 0 ? cached / prompt : 0;
  const perMinute = (s.last10Minutes || []).reduce((n, b) => n + (b?.requests || 0), 0);

  const points = chart || [];
  const costSpark = points.map((p) => p?.cost || 0);
  const tokenSpark = points.map((p) => p?.tokens || 0);
  const reqSpark = points.map((p) => p?.requests || 0);

  // "both" memakai biaya sebagai nilai utama (satu angka tidak bisa dua
  // satuan); token tetap terbaca di baris pendukung tile yang sama.
  const primaryIsCost = metric !== "tokens";

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      <Tile
        label={primaryIsCost ? (metric === "both" ? "Spend · tokens" : "Spend") : "Tokens"}
        unit={primaryIsCost ? "USD" : "total"}
        value={primaryIsCost ? cost : totalTokens}
        format={primaryIsCost ? fmtCost : (n) => fmtTokens(Math.round(n))}
        sub={
          primaryIsCost
            ? `${fmtTokens(totalTokens)} tok · ${fmtCost(requests ? cost / requests : 0)}/req`
            : `${fmtCost(cost)} · ${fmtFull(prompt)} in / ${fmtFull(completion)} out`
        }
        spark={primaryIsCost ? costSpark : tokenSpark}
        accent
        className="col-span-2 sm:col-span-1"
      />
      <Tile
        label="Requests"
        unit="count"
        value={requests}
        format={(n) => fmtFull(Math.round(n))}
        sub={`${perMinute} in last 10m · ${s.activeRequests?.length || 0} running`}
        spark={reqSpark}
      />
      <Tile
        label="Prompt"
        unit="tokens"
        value={prompt}
        format={(n) => fmtTokens(Math.round(n))}
        sub={`${fmtTokens(cached)} cached (${fmtPercent(cacheRatio * 100)})`}
        spark={tokenSpark}
      />
      <Tile
        label="Completion"
        unit="tokens"
        value={completion}
        format={(n) => fmtTokens(Math.round(n))}
        sub={`${fmtFull(requests ? Math.round(completion / requests) : 0)} avg / request`}
        spark={reqSpark}
      />
      <Tile
        label="Cache hit"
        unit="prompt"
        value={cacheRatio * 100}
        format={(n) => `${Math.round(n)}%`}
        sub={`${fmtTokens(cached)} of ${fmtTokens(prompt)} prompt reused`}
        spark={reqSpark}
      />
    </div>
  );
}
