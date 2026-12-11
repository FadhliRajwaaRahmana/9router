"use client";

import { fmtTokens } from "../stack/format";

function label(id, nodeNames) {
  if (!id) return "—";
  const named = nodeNames?.[id];
  if (named) return named;
  return id.length <= 24 ? id : `${id.slice(0, 15)}…`;
}

function elapsed(startedAt, fallbackMs, now) {
  const t = startedAt ? Date.parse(startedAt) : NaN;
  const ms = Number.isFinite(t) ? Math.max(0, now - t) : fallbackMs;
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "—";
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${String(m % 60).padStart(2, "0")}m`;
}

function ago(timestamp, now) {
  const t = typeof timestamp === "number" ? timestamp : Date.parse(timestamp);
  if (!Number.isFinite(t)) return "—";
  const s = Math.max(0, Math.floor((now - t) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

/** Bar 10 menit terakhir — menandai ritme, bukan nilai absolut. */
function MinuteBars({ buckets }) {
  const values = (buckets || []).map((b) => b?.requests || 0);
  const max = Math.max(1, ...values);
  const total = values.reduce((n, v) => n + v, 0);
  return (
    <div className="rounded-lg border border-border-subtle bg-bg-alt/50 px-2 pb-1.5 pt-1">
      <div className="flex items-center justify-between text-[10px] text-text-muted">
        <span>requests / minute</span>
        <span className="font-mono tabular-nums">{total} in 10m</span>
      </div>
      <div className="mt-1 flex h-7 items-end gap-1">
        {values.map((v, i) => (
          <div key={i} className="relative h-full flex-1 overflow-hidden rounded-sm bg-border/30">
            <div
              className="absolute bottom-0 w-full rounded-sm bg-primary"
              style={{
                height: v === 0 ? "3px" : `${Math.max(8, (v / max) * 100)}%`,
                opacity: v === 0 ? 0.35 : 0.85,
              }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function LiveRail({ live, buckets = [], now, nodeNames }) {
  const active = live?.activeRequests || [];
  const recent = live?.recentRequests || [];

  const rate = buckets.reduce((n, b) => n + (b?.requests || 0), 0);

  return (
    <section className="flex h-full min-w-0 flex-col rounded-2xl border border-border bg-surface">
      <header className="flex items-center justify-between gap-2 border-b border-border-subtle px-4 pb-3 pt-3.5">
        <div>
          <h2 className="text-sm font-semibold text-text-main">Live</h2>
          <p className="mt-0.5 text-[11px] text-text-muted">
            {active.length ? `${active.length} running` : "idle"} · {rate} req / 10m
          </p>
        </div>
        <span
          className={`h-2 w-2 rounded-full ${active.length ? "animate-pulse bg-success" : "bg-text-muted/40"}`}
          aria-label={active.length ? "Stream active" : "Stream idle"}
        />
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 px-4 py-3">
        <MinuteBars buckets={buckets} />

        <div>
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-text-muted">
            Running
          </p>
          {active.length === 0 ? (
            <p className="py-2 text-[11px] text-text-muted">No request in flight.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border-subtle">
              {active.slice(0, 5).map((a, i) => (
                <li
                  key={`${a.model}|${a.provider}|${a.account}|${a.startedAt || "?"}|${i}`}
                  className="flex min-w-0 items-center gap-2 py-1.5"
                >
                  <span className="relative flex h-1.5 w-1.5 shrink-0">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-50" />
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-success" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12px] font-medium text-text-main">{a.model}</p>
                    <p className="truncate text-[10px] text-text-muted">
                      {label(a.provider, nodeNames)} · {a.account || "local"}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-[10px] tabular-nums text-text-main">
                      {a.inputEstimated ? "~" : ""}
                      {fmtTokens(a.inputTokens || 0)} ↓ · {fmtTokens(a.outputTokens || 0)} ↑
                    </p>
                    <p className="text-[10px] tabular-nums text-text-muted">
                      {elapsed(a.startedAt, a.elapsedMs, now)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="min-h-0">
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-text-muted">
            Recent
          </p>
          {recent.length === 0 ? (
            <p className="py-2 text-[11px] text-text-muted">No finished request yet.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border-subtle">
              {recent.slice(0, 6).map((r, i) => {
                const failed = r.status && r.status !== "ok";
                return (
                  <li key={`${r.model}|${r.account}|${r.timestamp}|${i}`} className="flex min-w-0 items-center gap-2 py-1.5">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${failed ? "bg-danger" : "bg-success"}`}
                      aria-label={failed ? "failed" : "ok"}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12px] text-text-main">{r.model}</p>
                      <p className="truncate text-[10px] text-text-muted">
                        {label(r.provider, nodeNames)} · {r.account || "local"}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono text-[10px] tabular-nums text-text-main">
                        {fmtTokens(r.totalTokens || (r.promptTokens || 0) + (r.completionTokens || 0))}
                      </p>
                      <p className="text-[10px] tabular-nums text-text-muted">{ago(r.timestamp, now)}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
