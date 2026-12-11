"use client";

import { useMemo, useState } from "react";
import RequestDrill from "../stack/RequestDrill";
import { fmtCost, fmtFull, fmtPercent, fmtTokens } from "../stack/format";

const DIMENSIONS = [
  { id: "provider", label: "Providers", key: "byProvider" },
  { id: "model", label: "Models", key: "byModel" },
  { id: "account", label: "Accounts", key: "byAccount" },
  { id: "endpoint", label: "Endpoints", key: "byEndpoint" },
  { id: "apiKey", label: "API keys", key: "byApiKey" },
];

function baseRow(d, provider) {
  const prompt = d?.promptTokens || 0;
  const completion = d?.completionTokens || 0;
  const cached = d?.cachedTokens || 0;
  return {
    requests: d?.requests || 0,
    prompt,
    completion,
    cached,
    tokens: prompt + completion,
    cost: d?.cost || 0,
    provider: provider || d?.provider || null,
    rawModel: d?.rawModel || null,
  };
}

function normalize(stats, dimension, nodeNames) {
  const map = stats?.[dimension] || {};
  return Object.entries(map).map(([id, d]) => {
    const row = baseRow(d, d?.provider);
    if (dimension === "byProvider") {
      return { ...row, id, label: nodeNames?.[id] || id, sub: "provider", providerId: id };
    }
    if (dimension === "byModel") {
      return { ...row, id, label: d?.rawModel || id, sub: nodeNames?.[d?.provider] || d?.provider || "—" };
    }
    if (dimension === "byAccount") {
      return {
        ...row,
        id,
        label: d?.accountName || d?.rawModel || id,
        sub: `${d?.rawModel || "—"} · ${nodeNames?.[d?.provider] || d?.provider || "—"}`,
      };
    }
    if (dimension === "byEndpoint") {
      return { ...row, id, label: d?.endpoint || id, sub: nodeNames?.[d?.provider] || d?.provider || "—" };
    }
    return {
      ...row,
      id,
      label: d?.keyName || id,
      sub: `${d?.rawModel || "—"} · ${nodeNames?.[d?.provider] || d?.provider || "—"}`,
    };
  });
}

function SortHead({ label, active, dir, onClick, className = "" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center justify-end gap-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/45 ${className} ${
        active ? "text-text-main" : "text-text-muted hover:text-text-main"
      }`}
      aria-label={`Sort by ${label}${active ? ` (${dir})` : ""}`}
    >
      {label}
      {active && (
        <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
          {dir === "asc" ? "arrow_upward" : "arrow_downward"}
        </span>
      )}
    </button>
  );
}

export default function BreakdownPanel({ stats, metric, query, nodeNames, colorOf, period }) {
  const [dimensionId, setDimensionId] = useState("provider");
  const [sort, setSort] = useState({ key: null, dir: "desc" });
  const [expanded, setExpanded] = useState(null);

  const dimension = DIMENSIONS.find((d) => d.id === dimensionId) || DIMENSIONS[0];

  const rows = useMemo(() => normalize(stats, dimension.key, nodeNames), [stats, dimension.key, nodeNames]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        String(r.label).toLowerCase().includes(q) ||
        String(r.sub || "").toLowerCase().includes(q),
    );
  }, [rows, query]);

  const basis = sort.key || metric;
  const sorted = useMemo(() => {
    const value = (r) => (basis === "requests" ? r.requests : basis === "tokens" ? r.tokens : r.cost);
    const next = [...filtered].sort((a, b) => value(b) - value(a));
    return sort.dir === "asc" ? next.reverse() : next;
  }, [filtered, basis, sort.dir]);

  const grandTotal = useMemo(() => {
    return filtered.reduce((acc, r) => {
      acc.cost += r.cost;
      acc.tokens += r.tokens;
      acc.requests += r.requests;
      return acc;
    }, { cost: 0, tokens: 0, requests: 0 });
  }, [filtered]);

  const totalForBasis = basis === "requests" ? grandTotal.requests : basis === "tokens" ? grandTotal.tokens : grandTotal.cost;

  const toggleSort = (key) => {
    setSort((prev) => {
      if (prev.key === key) return { key, dir: prev.dir === "desc" ? "asc" : "desc" };
      return { key, dir: "desc" };
    });
  };

  const basisLabel = basis === "requests" ? "Req" : basis === "tokens" ? "Tokens" : "Cost";

  return (
    <section className="flex min-w-0 flex-col rounded-2xl border border-border bg-surface xl:self-start">
      <header className="border-b border-border-subtle px-4 pb-0 pt-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-text-main">Breakdown</h2>
            <p className="mt-0.5 text-[11px] text-text-muted">
              {fmtFull(grandTotal.requests)} requests · {fmtTokens(grandTotal.tokens)} tokens · {fmtCost(grandTotal.cost)}
            </p>
          </div>
          <div className="flex items-center gap-1 text-[10px] text-text-muted">
            <span className="hidden sm:inline">Sorted by</span>
            <span className="rounded border border-border bg-bg-subtle px-1.5 py-0.5 font-medium text-text-main">
              {basisLabel}
            </span>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Breakdown dimension"
          className="-mx-1 mt-2 flex gap-1 overflow-x-auto px-1 pb-0"
        >
          {DIMENSIONS.map((d) => {
            const active = d.id === dimensionId;
            return (
              <button
                key={d.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => {
                  setDimensionId(d.id);
                  setExpanded(null);
                }}
                className={`relative shrink-0 rounded-t-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/45 ${
                  active
                    ? "text-text-main after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-primary"
                    : "text-text-muted hover:text-text-main"
                }`}
              >
                {d.label}
              </button>
            );
          })}
        </div>
      </header>

      <div className="hidden items-center gap-2 border-b border-border-subtle px-4 py-1.5 sm:grid sm:grid-cols-[minmax(0,1fr)_64px_88px_88px]">
        <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-text-muted">
          {dimension.label}
        </span>
        <SortHead label="Req" active={basis === "requests"} dir={sort.dir} onClick={() => toggleSort("requests")} />
        <SortHead label="Tokens" active={basis === "tokens"} dir={sort.dir} onClick={() => toggleSort("tokens")} />
        <SortHead label="Cost" active={basis === "cost"} dir={sort.dir} onClick={() => toggleSort("cost")} />
      </div>

      <div className="min-h-0 max-h-[560px] flex-1 overflow-y-auto">
        {sorted.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-text-muted">
            {query ? `No row matches “${query}”.` : "No usage recorded for this period."}
          </p>
        ) : (
          <ul className="divide-y divide-border-subtle">
            {sorted.map((row) => {
              const isOpen = expanded === row.id;
              const sharePct =
                totalForBasis > 0
                  ? ((basis === "requests" ? row.requests : basis === "tokens" ? row.tokens : row.cost) / totalForBasis) * 100
                  : 0;
              const primary =
                basis === "requests"
                  ? fmtFull(row.requests)
                  : basis === "tokens"
                    ? fmtTokens(row.tokens)
                    : fmtCost(row.cost);

              return (
                <li key={row.id}>
                  <button
                    type="button"
                    onClick={() => setExpanded(isOpen ? null : row.id)}
                    aria-expanded={isOpen}
                    className="group flex w-full flex-col gap-1 px-4 py-2 text-left transition-colors hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/35 sm:grid sm:grid-cols-[minmax(0,1fr)_64px_88px_88px] sm:items-center sm:gap-2"
                    title={`${row.label} — ${fmtCost(row.cost)} · ${fmtFull(row.tokens)} tokens · ${fmtFull(row.requests)} requests`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor:
                            dimension.id === "provider"
                              ? colorOf(row.providerId)
                              : "var(--color-text-muted)",
                          opacity: dimension.id === "provider" ? 1 : 0.45,
                        }}
                        aria-hidden="true"
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-[12px] font-medium text-text-main">{row.label}</span>
                        <span className="block truncate text-[10px] text-text-muted">
                          {row.requests} req · {fmtTokens(row.prompt)} in · {fmtTokens(row.completion)} out
                          {row.cached > 0 ? ` · ${fmtPercent(row.prompt ? (row.cached / row.prompt) * 100 : 0)} cached` : ""}
                        </span>
                      </span>
                      <span className="ml-auto shrink-0 font-mono text-[12px] tabular-nums text-text-main sm:hidden">
                        {primary}
                      </span>
                      <span
                        className="material-symbols-outlined shrink-0 text-[14px] text-text-muted transition-transform group-hover:text-text-main"
                        aria-hidden="true"
                        style={{ transform: isOpen ? "rotate(90deg)" : "none" }}
                      >
                        chevron_right
                      </span>
                    </span>

                    <span className="hidden text-right font-mono text-[11px] tabular-nums text-text-main sm:block">
                      {fmtFull(row.requests)}
                    </span>
                    <span className="hidden text-right font-mono text-[11px] tabular-nums text-text-main sm:block">
                      {fmtTokens(row.tokens)}
                    </span>
                    <span className="hidden text-right font-mono text-[11px] tabular-nums text-text-main sm:block">
                      {fmtCost(row.cost)}
                    </span>

                    <span className="mt-0.5 block h-1 w-full overflow-hidden rounded-full bg-bg-subtle sm:col-span-4">
                      <span
                        className="block h-full rounded-full bg-primary/70"
                        style={{ width: `${Math.max(1, Math.min(100, sharePct))}%` }}
                      />
                    </span>
                  </button>

                  {isOpen && (
                    <div className="border-t border-border-subtle bg-bg-alt/40 px-3 py-2">
                      <RequestDrill
                        provider={dimension.id === "provider" ? row.providerId : row.provider || undefined}
                        model={row.rawModel || undefined}
                        period={period}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
