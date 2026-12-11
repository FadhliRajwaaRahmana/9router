"use client";

import { useMemo, useState } from "react";
import RequestDrill from "../stack/RequestDrill";
import { fmtCost, fmtFull, fmtPercent, fmtTokens } from "../stack/format";

const TABS = [
  { id: "tree", label: "Providers" },
  { id: "models", label: "Models" },
  { id: "accounts", label: "Accounts" },
  { id: "endpoints", label: "Endpoints" },
  { id: "keys", label: "API keys" },
];

const EMPTY = { cost: 0, tokens: 0, requests: 0, prompt: 0, cached: 0 };

function num(d, k) {
  return Number(d?.[k]) || 0;
}

/** Satu baris ternormalisasi dari entri stats mana pun. */
function rowOf(d, label, sub, extra = {}) {
  const prompt = num(d, "promptTokens");
  const completion = num(d, "completionTokens");
  return {
    label,
    sub,
    requests: num(d, "requests"),
    prompt,
    completion,
    cached: num(d, "cachedTokens"),
    tokens: prompt + completion,
    cost: num(d, "cost"),
    rawModel: d?.rawModel || extra.rawModel || null,
    provider: d?.provider || extra.provider || null,
    ...extra,
  };
}

function addInto(acc, r) {
  acc.cost += r.cost;
  acc.tokens += r.tokens;
  acc.requests += r.requests;
  acc.prompt += r.prompt;
  acc.cached += r.cached;
  return acc;
}

/**
 * Bangun pohon provider → model → akun dari peta stats yang sudah ada.
 *
 * Tidak ada endpoint baru: `byProvider` memberi total provider, `byModel`
 * membawa `provider`+`rawModel`, `byAccount` membawa keduanya plus nama akun.
 * Karena semuanya berasal dari payload yang sama (REST/SSE), setiap push
 * langsung memperbarui seluruh tingkat — angka induk dan anak tidak pernah
 * berasal dari dua snapshot berbeda.
 */
function buildTree(stats, nodeNames) {
  const byProvider = stats?.byProvider || {};
  const models = Object.values(stats?.byModel || {});
  const accounts = Object.values(stats?.byAccount || {});

  const providers = Object.entries(byProvider).map(([id, d]) => {
    const label = nodeNames?.[id] || id;
    const ownModels = models
      .filter((m) => m?.provider === id)
      .map((m) => {
        const modelRow = rowOf(m, m.rawModel || "—", label, { providerId: id });
        const kids = accounts
          .filter((a) => a?.provider === id && a?.rawModel === m.rawModel)
          .map((a) =>
            rowOf(a, a.accountName || "—", m.rawModel || "—", { providerId: id }),
          );
        return { ...modelRow, children: kids };
      });
    return {
      ...rowOf(d, label, `${ownModels.length} model${ownModels.length === 1 ? "" : "s"}`, { providerId: id, id }),
      children: ownModels,
    };
  });

  return providers;
}

function flatRows(stats, nodeNames, tab) {
  if (tab === "models") {
    return Object.values(stats?.byModel || {}).map((d) =>
      rowOf(d, d?.rawModel || "—", nodeNames?.[d?.provider] || d?.provider || "—", {
        providerId: d?.provider,
      }),
    );
  }
  if (tab === "accounts") {
    return Object.values(stats?.byAccount || {}).map((d) =>
      rowOf(d, d?.accountName || "—", `${d?.rawModel || "—"} · ${nodeNames?.[d?.provider] || d?.provider || "—"}`, {
        providerId: d?.provider,
      }),
    );
  }
  if (tab === "endpoints") {
    return Object.values(stats?.byEndpoint || {}).map((d) =>
      rowOf(d, d?.endpoint || "—", nodeNames?.[d?.provider] || d?.provider || "—", {
        providerId: d?.provider,
      }),
    );
  }
  return Object.values(stats?.byApiKey || {}).map((d) =>
    rowOf(d, d?.keyName || d?.id || "—", `${d?.rawModel || "—"} · ${nodeNames?.[d?.provider] || d?.provider || "—"}`, {
      providerId: d?.provider,
    }),
  );
}

function SortHead({ label, active, dir, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Sort by ${label}${active ? ` (${dir})` : ""}`}
      className={`flex items-center justify-end gap-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/45 ${
        active ? "text-text-main" : "text-text-muted hover:text-text-main"
      }`}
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

function Row({
  row,
  level,
  basis,
  total,
  open,
  onToggle,
  colorOf,
  showDot,
  children,
}) {
  const sharePct = total > 0 ? ((row[basis] || 0) / total) * 100 : 0;
  const primary =
    basis === "requests" ? fmtFull(row.requests) : basis === "tokens" ? fmtTokens(row.tokens) : fmtCost(row.cost);
  const hasChildren = (row.children?.length || 0) > 0;
  const avgCost = row.requests > 0 ? row.cost / row.requests : 0;
  const cachePct = row.prompt > 0 ? (row.cached / row.prompt) * 100 : null;

  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={hasChildren ? open : undefined}
        className="group flex w-full flex-col gap-1 py-2 pr-3 text-left transition-colors hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/35 sm:grid sm:grid-cols-[minmax(0,1fr)_64px_84px_84px] sm:items-center sm:gap-2"
        style={{ paddingLeft: 12 + level * 16 }}
        title={`${row.label} — ${fmtCost(row.cost)} · ${fmtFull(row.tokens)} tokens · ${fmtFull(row.requests)} requests`}
      >
        <span className="flex min-w-0 items-center gap-2">
          {hasChildren ? (
            <span
              className="material-symbols-outlined shrink-0 text-[14px] text-text-muted transition-transform group-hover:text-text-main"
              aria-hidden="true"
              style={{ transform: open ? "rotate(90deg)" : "none" }}
            >
              chevron_right
            </span>
          ) : (
            <span className="w-[14px] shrink-0" aria-hidden="true" />
          )}
          {showDot && (
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: colorOf(row.providerId) }}
              aria-hidden="true"
            />
          )}
          <span className="min-w-0">
            <span className="block truncate text-[12px] font-medium text-text-main">{row.label}</span>
            <span className="block truncate text-[10px] text-text-muted">
              {row.sub} · {row.requests} req · {fmtCost(avgCost)}/req
              {cachePct != null && row.cached > 0 ? ` · ${fmtPercent(cachePct)} cached` : ""}
            </span>
          </span>
          <span className="ml-auto shrink-0 font-mono text-[12px] tabular-nums text-text-main sm:hidden">
            {primary}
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

        <span
          className="mt-0.5 block h-1 w-full overflow-hidden rounded-full bg-bg-subtle sm:col-span-4"
          style={{ marginLeft: 0 }}
        >
          <span
            className="block h-full rounded-full bg-primary/70"
            style={{ width: `${Math.max(1, Math.min(100, sharePct))}%` }}
          />
        </span>
      </button>
      {open && children}
    </li>
  );
}

export default function BreakdownPanel({ stats, metric, query, nodeNames, colorOf, period }) {
  const [tab, setTab] = useState("tree");
  const [sort, setSort] = useState({ key: null, dir: "desc" });
  const [open, setOpen] = useState(() => new Set());
  const [providerFilter, setProviderFilter] = useState("");
  const [modelFilter, setModelFilter] = useState("");
  const [drill, setDrill] = useState(null);

  const basis = sort.key || (metric === "both" ? "cost" : metric);
  const q = query.trim().toLowerCase();

  const tree = useMemo(() => buildTree(stats, nodeNames), [stats, nodeNames]);
  const flat = useMemo(() => flatRows(stats, nodeNames, tab), [stats, nodeNames, tab]);

  const providerOptions = useMemo(
    () => tree.map((p) => ({ id: p.providerId, label: p.label })),
    [tree],
  );
  const modelOptions = useMemo(() => {
    const src = providerFilter ? tree.filter((p) => p.providerId === providerFilter) : tree;
    const seen = new Set();
    const out = [];
    for (const p of src) {
      for (const m of p.children || []) {
        if (m.rawModel && !seen.has(m.rawModel)) {
          seen.add(m.rawModel);
          out.push({ id: m.rawModel, label: m.rawModel });
        }
      }
    }
    return out;
  }, [tree, providerFilter]);

  // Saringan diterapkan ke pohon: induk tetap tampil bila salah satu anaknya
  // cocok, sehingga hasil pencarian tidak pernah kehilangan konteksnya.
  const visibleTree = useMemo(() => {
    const match = (r) => {
      if (providerFilter && r.providerId !== providerFilter) return false;
      if (modelFilter && r.rawModel && r.rawModel !== modelFilter) return false;
      if (!q) return true;
      return `${r.label} ${r.sub}`.toLowerCase().includes(q);
    };
    return tree
      .map((p) => {
        if (providerFilter && p.providerId !== providerFilter) return null;
        const kids = (p.children || [])
          .filter((m) => !modelFilter || m.rawModel === modelFilter)
          .filter((m) => {
            if (!q) return true;
            if (match(m)) return true;
            return (m.children || []).some((a) => match(a));
          });
        if (q && !match(p) && kids.length === 0) return null;
        return { ...p, children: kids };
      })
      .filter(Boolean);
  }, [tree, providerFilter, modelFilter, q]);

  const filteredFlat = useMemo(() => {
    return flat.filter((r) => {
      if (providerFilter && r.providerId !== providerFilter) return false;
      if (modelFilter && r.rawModel && r.rawModel !== modelFilter) return false;
      if (!q) return true;
      return `${r.label} ${r.sub}`.toLowerCase().includes(q);
    });
  }, [flat, providerFilter, modelFilter, q]);

  const totals = useMemo(() => {
    // Hanya baris level teratas yang dijumlahkan: anak sudah bagian dari induk.
    const top = tab === "tree" ? visibleTree : filteredFlat;
    return top.reduce((acc, r) => addInto(acc, r), { ...EMPTY });
  }, [tab, visibleTree, filteredFlat]);

  const sortRows = (rows) => {
    const val = (r) => (basis === "requests" ? r.requests : basis === "tokens" ? r.tokens : r.cost);
    const next = [...rows].sort((a, b) => val(b) - val(a));
    return sort.dir === "asc" ? next.reverse() : next;
  };

  const toggle = (key) => {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const hasFilter = Boolean(providerFilter || modelFilter || q);
  const totalForBasis = totals[basis] || 0;

  const renderRow = (row, level, keyPrefix, showDot, denom) => {
    const key = `${keyPrefix}:${row.id || row.label}`;
    const isOpen = open.has(key);
    // Share anak dihitung terhadap INDUKNYA (model = % provider, akun = % model),
    // bukan terhadap total halaman — itu yang membuat "berapa bagian model ini
    // dari provider" langsung terbaca.
    const childDenom = row[basis] || 0;
    const children = row.children ? (
      <ul className="divide-y divide-border-subtle">
        {sortRows(row.children).map((child, i) =>
          renderRow(child, level + 1, `${key}:${i}`, false, childDenom),
        )}
      </ul>
    ) : null;
    return (
      <Row
        key={key}
        row={row}
        level={level}
        basis={basis}
        total={denom}
        open={isOpen}
        onToggle={() => {
          if (row.children?.length) toggle(key);
          else setDrill(drill?.key === key ? null : { key, provider: row.providerId || row.provider, model: row.rawModel });
        }}
        colorOf={colorOf}
        showDot={showDot}
      >
        {children}
      </Row>
    );
  };

  return (
    <section className="flex min-w-0 flex-col rounded-2xl border border-border bg-surface xl:self-start">
      <header className="border-b border-border-subtle px-4 pb-0 pt-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-text-main">Breakdown</h2>
            <p className="mt-0.5 text-[11px] text-text-muted">
              {fmtFull(totals.requests)} requests · {fmtTokens(totals.tokens)} tokens · {fmtCost(totals.cost)}
              {hasFilter ? " (filtered)" : ""}
            </p>
          </div>
          <div className="flex items-center gap-1 text-[10px] text-text-muted">
            <span className="hidden sm:inline">Sorted by</span>
            <span className="rounded border border-border bg-bg-subtle px-1.5 py-0.5 font-medium text-text-main">
              {basis === "requests" ? "Req" : basis === "tokens" ? "Tokens" : "Cost"}
            </span>
          </div>
        </div>

        {/* Filter bar — options saling bergantung, dan nilainya selalu
            direkonsiliasi saat data berubah (mis. provider hilang dari
            periode baru). */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <select
            value={providerFilter}
            onChange={(e) => {
              setProviderFilter(e.target.value);
              setModelFilter("");
              setDrill(null);
            }}
            aria-label="Filter by provider"
            className="h-7 max-w-[180px] rounded-lg border border-border bg-surface px-1.5 text-[11px] text-text-main focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="">All providers</option>
            {providerOptions.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
          <select
            value={modelFilter}
            onChange={(e) => {
              setModelFilter(e.target.value);
              setDrill(null);
            }}
            aria-label="Filter by model"
            className="h-7 max-w-[180px] rounded-lg border border-border bg-surface px-1.5 text-[11px] text-text-main focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="">All models</option>
            {modelOptions.map((m) => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </select>
          {hasFilter && (
            <button
              type="button"
              onClick={() => {
                setProviderFilter("");
                setModelFilter("");
                setDrill(null);
              }}
              className="h-7 rounded-lg border border-border bg-bg-subtle px-2 text-[11px] text-text-muted transition-colors hover:text-text-main focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/45"
            >
              Clear
            </button>
          )}
        </div>

        <div role="tablist" aria-label="Breakdown dimension" className="-mx-1 mt-2 flex gap-1 overflow-x-auto px-1 pb-0">
          {TABS.map((d) => {
            const active = d.id === tab;
            return (
              <button
                key={d.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => {
                  setTab(d.id);
                  setDrill(null);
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

      <div className="hidden items-center gap-2 border-b border-border-subtle px-4 py-1.5 sm:grid sm:grid-cols-[minmax(0,1fr)_64px_84px_84px]">
        <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-text-muted">
          {tab === "tree" ? "Provider → model → account" : TABS.find((t) => t.id === tab)?.label}
        </span>
        <SortHead label="Req" active={basis === "requests"} dir={sort.dir} onClick={() => setSort({ key: "requests", dir: basis === "requests" && sort.dir === "desc" ? "asc" : "desc" })} />
        <SortHead label="Tokens" active={basis === "tokens"} dir={sort.dir} onClick={() => setSort({ key: "tokens", dir: basis === "tokens" && sort.dir === "desc" ? "asc" : "desc" })} />
        <SortHead label="Cost" active={basis === "cost"} dir={sort.dir} onClick={() => setSort({ key: "cost", dir: basis === "cost" && sort.dir === "desc" ? "asc" : "desc" })} />
      </div>

      <div className="min-h-0 max-h-[560px] flex-1 overflow-y-auto">
        {tab === "tree" ? (
          visibleTree.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-text-muted">
              {hasFilter ? "No provider/model matches the current filter." : "No usage recorded for this period."}
            </p>
          ) : (
            <ul className="divide-y divide-border-subtle">
              {sortRows(visibleTree).map((p) => renderRow(p, 0, "p", true, totalForBasis))}
            </ul>
          )
        ) : filteredFlat.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-text-muted">
            {hasFilter ? "No row matches the current filter." : "No usage recorded for this period."}
          </p>
        ) : (
          <ul className="divide-y divide-border-subtle">
            {sortRows(filteredFlat).map((r, i) => renderRow(r, 0, `f${i}`, false, totalForBasis))}
          </ul>
        )}

        {drill && (
          <div className="border-t border-border-subtle bg-bg-alt/40 px-3 py-2">
            <RequestDrill
              provider={drill.provider || undefined}
              model={drill.model || undefined}
              period={period}
            />
          </div>
        )}
      </div>
    </section>
  );
}
