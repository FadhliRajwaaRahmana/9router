"use client";

import { useMemo, useState } from "react";
import { fmtCost, fmtTokens, PERIOD_LABELS } from "../stack/format";

/**
 * HeatPanel — sebaran pemakaian sepanjang periode.
 *
 * Satu hue dengan intensitas bertingkat (sequential), bukan warna acak per
 * sel: panjang/terang harus berarti besaran, bukan identitas. Sel bisa diklik
 * untuk membaca angka tepatnya; tooltip bawaan browser jadi lapis kedua.
 */
export default function HeatPanel({ chart, period, metric }) {
  const [picked, setPicked] = useState(null);

  const rows = useMemo(() => {
    const list = Array.isArray(chart) ? chart : [];
    return list.map((r) => ({
      label: r?.label || "",
      cost: r?.cost || 0,
      tokens: r?.tokens || 0,
      requests: r?.requests || 0,
    }));
  }, [chart]);

  const key = metric === "tokens" ? "tokens" : "cost";
  const max = Math.max(0, ...rows.map((r) => r[key]));

  const busiest = useMemo(() => {
    if (!rows.length || max <= 0) return null;
    return rows.find((r) => r[key] === max) || null;
  }, [rows, key, max]);

  const active = picked != null ? rows[picked] : null;

  return (
    <section className="flex min-w-0 flex-col rounded-2xl border border-border bg-surface">
      <header className="flex items-start justify-between gap-2 border-b border-border-subtle px-4 pb-2.5 pt-3.5">
        <div>
          <h2 className="text-sm font-semibold text-text-main">Activity</h2>
          <p className="mt-0.5 text-[11px] text-text-muted">
            {PERIOD_LABELS?.[period] || period} · busiest{" "}
            {busiest ? `${busiest.label} (${key === "tokens" ? fmtTokens(busiest.tokens) : fmtCost(busiest.cost)})` : "—"}
          </p>
        </div>
      </header>

      <div className="px-4 py-3">
        {rows.length === 0 ? (
          <p className="py-4 text-center text-xs text-text-muted">No activity in this period.</p>
        ) : (
          <div
            className="grid gap-1"
            style={{ gridTemplateColumns: "repeat(auto-fill, minmax(12px, 1fr))" }}
            role="group"
            aria-label="Usage intensity per time bucket"
          >
            {rows.map((r, i) => {
              const intensity = max > 0 ? r[key] / max : 0;
              const value = key === "tokens" ? fmtTokens(r.tokens) : fmtCost(r.cost);
              return (
                <button
                  key={`${r.label}-${i}`}
                  type="button"
                  onClick={() => setPicked(picked === i ? null : i)}
                  title={`${r.label} · ${value} · ${r.requests} req`}
                  aria-label={`${r.label}: ${value}, ${r.requests} requests`}
                  aria-pressed={picked === i}
                  className={`aspect-square w-full rounded-[3px] transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
                    picked === i ? "ring-2 ring-primary/60" : ""
                  }`}
                  style={{
                    backgroundColor:
                      intensity === 0
                        ? "var(--color-bg-subtle)"
                        : `color-mix(in oklab, var(--color-primary) ${Math.round(12 + intensity * 88)}%, var(--color-surface))`,
                  }}
                />
              );
            })}
          </div>
        )}

        <div className="mt-3 flex min-h-[18px] items-center justify-between gap-2 border-t border-border-subtle pt-2 text-[11px]">
          <span className="truncate text-text-muted">
            {active ? `${active.label} · ${active.requests} req` : "Click a cell for exact numbers"}
          </span>
          <span className="shrink-0 font-mono tabular-nums text-text-main">
            {active ? (key === "tokens" ? fmtTokens(active.tokens) : fmtCost(active.cost)) : ""}
          </span>
        </div>
      </div>
    </section>
  );
}
