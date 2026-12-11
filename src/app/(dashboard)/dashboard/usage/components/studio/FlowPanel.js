"use client";

import { useMemo } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  ReferenceDot,
} from "recharts";
import { fmtCost, fmtTokens, PERIOD_LABELS } from "../stack/format";

/**
 * FlowPanel — satu seri agregat dari /api/usage/chart.
 *
 * Bentuk chart sengaja satu sumbu: biaya dan token tidak pernah digambar
 * bersama. Pilihan basis di toolbar menentukan mana yang tampil, dan sumbu-Y
 * hanya membawa besaran itu.
 */

function compactAxis(n) {
  const v = Number(n) || 0;
  if (v === 0) return "0";
  if (v < 1) return `$${v.toFixed(2)}`;
  if (v < 1000) return `$${Math.round(v)}`;
  if (v < 1_000_000) return `$${Math.round(v / 1000)}k`;
  return `$${(v / 1_000_000).toFixed(1)}M`;
}

function compactTokens(n) {
  const v = Number(n) || 0;
  if (v < 1000) return String(Math.round(v));
  if (v < 1_000_000) return `${Math.round(v / 1000)}k`;
  if (v < 1_000_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  return `${(v / 1_000_000_000).toFixed(1)}B`;
}

function ChartTooltip({ active, payload, label, metric }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload || {};
  return (
    <div className="rounded-lg border border-border bg-surface px-2.5 py-2 text-[11px] shadow-sm">
      <p className="mb-1 font-medium text-text-main">{label}</p>
      <p className="tabular-nums text-text-main">
        {metric === "tokens" ? `${fmtTokens(row.tokens || 0)} tokens` : fmtCost(row.cost || 0)}
      </p>
      <p className="tabular-nums text-text-muted">{row.requests || 0} requests</p>
    </div>
  );
}

export default function FlowPanel({ stats, chart, metric, period }) {
  const data = useMemo(() => {
    const rows = Array.isArray(chart) ? chart : [];
    return rows.map((r) => ({
      label: r?.label || "",
      cost: r?.cost || 0,
      tokens: r?.tokens || 0,
      requests: r?.requests || 0,
    }));
  }, [chart]);

  const isTokens = metric === "tokens";
  const isBoth = metric === "both";
  // "Both" tetap menggambar SATU sumbu (biaya); token muncul di judul dan
  // tooltip. Dua sumbu-Y pada satu plot akan mengarang korelasi.
  const key = isTokens ? "tokens" : "cost";

  const peak = useMemo(() => {
    if (!data.length) return null;
    return data.reduce((best, row, index) => (row[key] > (best?.row?.[key] ?? -1) ? { row, index } : best), null);
  }, [data, key]);

  const total = data.reduce((n, r) => n + (r[key] || 0), 0);
  const totalTokens = data.reduce((n, r) => n + (r.tokens || 0), 0);
  const totalRequests = data.reduce((n, r) => n + (r.requests || 0), 0);

  return (
    <section className="flex h-full min-w-0 flex-col rounded-2xl border border-border bg-surface">
      <header className="flex flex-wrap items-end justify-between gap-2 border-b border-border-subtle px-4 pb-3 pt-3.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-text-main">Flow</h2>
            <span className="rounded border border-border bg-bg-subtle px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-text-muted">
              {PERIOD_LABELS?.[period] || period}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-text-muted">
            {isTokens
              ? fmtTokens(total)
              : isBoth
                ? `${fmtCost(total)} · ${fmtTokens(totalTokens)} tokens`
                : fmtCost(total)}{" "}
            over {totalRequests.toLocaleString("en-US")} requests
          </p>
        </div>
        <div className="flex items-center gap-3 text-right">
          <div>
            <p className="text-[10px] uppercase tracking-[0.12em] text-text-muted">Peak</p>
            <p className="font-mono text-[11px] tabular-nums text-text-main">
              {peak ? `${peak.row.label} · ${isTokens ? fmtTokens(peak.row.tokens) : fmtCost(peak.row.cost)}` : "—"}
            </p>
          </div>
        </div>
      </header>

      <div
        className="min-h-[220px] flex-1 px-2 pb-1 pt-3 sm:min-h-[260px]"
        role="img"
        aria-label={`${isTokens ? "Token" : "Cost"} flow per ${period} bucket, ${totalRequests} requests total`}
      >
        {data.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-text-muted">
            No usage in this period yet.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="studioFlowFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.22} />
                  <stop offset="100%" stopColor="var(--color-primary)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--color-border-subtle)" strokeWidth={1} />
              <XAxis
                dataKey="label"
                tickLine={false}
                axisLine={false}
                tick={{ fill: "var(--color-text-muted)", fontSize: 10 }}
                minTickGap={24}
                interval="preserveStartEnd"
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={50}
                tick={{ fill: "var(--color-text-muted)", fontSize: 10 }}
                tickFormatter={isTokens ? compactTokens : compactAxis}
                tickCount={4}
                domain={[0, "auto"]}
              />
              <Tooltip
                cursor={{ stroke: "var(--color-border)", strokeWidth: 1 }}
                content={<ChartTooltip metric={metric} />}
              />
              <Area
                type="monotone"
                dataKey={key}
                stroke="var(--color-primary)"
                strokeWidth={2}
                fill="url(#studioFlowFill)"
                activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--color-surface)", fill: "var(--color-primary)" }}
                isAnimationActive={false}
              />
              {peak && (
                <ReferenceDot
                  x={peak.row.label}
                  y={peak.row[key]}
                  r={3}
                  fill="var(--color-primary)"
                  stroke="var(--color-surface)"
                  strokeWidth={2}
                  isFront
                />
              )}
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  );
}
