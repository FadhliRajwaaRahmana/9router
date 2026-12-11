"use client";

import { PERIOD_LABELS } from "../stack/format";

const METRICS = [
  { value: "cost", label: "Cost" },
  { value: "tokens", label: "Tokens" },
  { value: "both", label: "Cost + Tokens" },
];

function clock(now) {
  if (!now) return "--:--:--";
  const d = new Date(now);
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

/**
 * Toolbar Studio — status stream, basis angka, dan pencarian.
 *
 * Periode tetap milik halaman (satu-satunya kontrol yang mengubah permintaan
 * ke server); toolbar ini tidak menduplikasinya. Yang di sini hanya pilihan
 * LOKAL yang tidak memicu fetch: basis biaya/token dan kata kunci rincian.
 */
export default function Toolbar({
  period,
  metric,
  onMetricChange,
  query,
  onQueryChange,
  activeCount,
  now,
}) {
  const live = activeCount > 0;

  return (
    <div className="sticky top-0 z-20 -mx-1 flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-surface/85 px-3 py-2.5 backdrop-blur-md sm:-mx-0 sm:flex-nowrap">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] ${
            live
              ? "border-success/30 bg-success/10 text-success"
              : "border-border bg-bg-subtle text-text-muted"
          }`}
          aria-live="polite"
        >
          <span className="relative flex h-1.5 w-1.5">
            {live ? (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" />
            ) : null}
            <span
              className={`relative inline-flex h-1.5 w-1.5 rounded-full ${
                live ? "bg-success" : "bg-text-muted/60"
              }`}
            />
          </span>
          {live ? "Live" : "Idle"}
        </span>
        <span className="truncate text-xs text-text-muted">
          Usage · <span className="font-medium text-text-main">{PERIOD_LABELS?.[period] || period}</span>
        </span>
        <span className="hidden font-mono text-[11px] tabular-nums text-text-muted sm:inline">
          {clock(now)}
        </span>
        {activeCount > 0 && (
          <span className="hidden text-[11px] text-text-muted md:inline">
            {activeCount} running
          </span>
        )}
      </div>

      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap">
        <div
          role="group"
          aria-label="Value basis"
          className="flex shrink-0 items-center rounded-lg border border-border bg-bg-subtle p-0.5"
        >
          {METRICS.map((m) => (
            <button
              key={m.value}
              type="button"
              aria-pressed={metric === m.value}
              onClick={() => onMetricChange(m.value)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/45 ${
                metric === m.value
                  ? "bg-surface text-text-main shadow-sm"
                  : "text-text-muted hover:text-text-main"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <label className="relative flex w-full min-w-0 items-center sm:w-52 sm:flex-none">
          <span
            className="material-symbols-outlined pointer-events-none absolute left-2 text-[16px] text-text-muted"
            aria-hidden="true"
          >
            search
          </span>
          <input
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Filter model, account…"
            aria-label="Filter breakdown rows"
            className="h-8 w-full rounded-lg border border-border bg-surface pl-8 pr-7 text-xs text-text-main placeholder:text-text-muted/70 focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          {query && (
            <button
              type="button"
              onClick={() => onQueryChange("")}
              aria-label="Clear filter"
              className="absolute right-1.5 rounded p-0.5 text-text-muted hover:text-text-main focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/45"
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                close
              </span>
            </button>
          )}
        </label>
      </div>
    </div>
  );
}
