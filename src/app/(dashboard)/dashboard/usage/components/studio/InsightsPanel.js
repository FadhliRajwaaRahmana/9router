"use client";

import { useMemo } from "react";
import { fmtCost, fmtFull, fmtPercent, fmtTokens } from "../stack/format";

function topBy(map, key, metric) {
  const rows = Object.entries(map || {});
  if (!rows.length) return null;
  const value = (d) => (metric === "tokens" ? (d?.promptTokens || 0) + (d?.completionTokens || 0) : d?.cost || 0);
  return rows.reduce((best, [id, d]) => (value(d) > value(best[1]) ? [id, d] : best));
}

function InsightRow({ icon, label, value, sub }) {
  return (
    <li className="flex items-center gap-2 py-1.5">
      <span className="material-symbols-outlined text-[15px] text-text-muted" aria-hidden="true">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[10px] uppercase tracking-[0.1em] text-text-muted">{label}</p>
        <p className="truncate text-[12px] font-medium text-text-main" title={value}>
          {value}
        </p>
      </div>
      {sub && <span className="shrink-0 font-mono text-[10px] tabular-nums text-text-muted">{sub}</span>}
    </li>
  );
}

export default function InsightsPanel({ stats }) {
  const s = stats || {};
  const metric = "cost";

  const prompt = s.totalPromptTokens || 0;
  const output = s.totalCompletionTokens || 0;
  const cached = s.totalCachedTokens || 0;
  const requests = s.totalRequests || 0;
  const cost = s.totalCost || 0;

  const topModel = useMemo(() => topBy(s.byModel, "rawModel", metric), [s.byModel]);
  const topProvider = useMemo(() => topBy(s.byProvider, "id", metric), [s.byProvider]);
  const topAccount = useMemo(() => topBy(s.byAccount, "accountName", metric), [s.byAccount]);

  const modelName = topModel ? topModel[1]?.rawModel || topModel[0] : "—";
  const providerName = topProvider ? topProvider[0] : "—";
  const accountName = topAccount ? topAccount[1]?.accountName || topAccount[0] : "—";

  const cacheRatio = prompt > 0 ? (cached / prompt) * 100 : null;
  const avgCost = requests > 0 ? cost / requests : 0;

  return (
    <section className="flex min-w-0 flex-col rounded-2xl border border-border bg-surface">
      <header className="border-b border-border-subtle px-4 pb-2.5 pt-3.5">
        <h2 className="text-sm font-semibold text-text-main">Signals</h2>
        <p className="mt-0.5 text-[11px] text-text-muted">What the totals are made of</p>
      </header>

      <div className="px-4 py-2">
        <div className="grid grid-cols-2 gap-2 border-b border-border-subtle pb-3">
          <div className="rounded-lg border border-border-subtle bg-bg-alt/60 px-2.5 py-2">
            <p className="text-[10px] uppercase tracking-[0.1em] text-text-muted">Cache hit</p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums text-text-main">
              {cacheRatio == null ? "—" : fmtPercent(cacheRatio)}
            </p>
            <p className="text-[10px] text-text-muted">{fmtTokens(cached)} reused</p>
          </div>
          <div className="rounded-lg border border-border-subtle bg-bg-alt/60 px-2.5 py-2">
            <p className="text-[10px] uppercase tracking-[0.1em] text-text-muted">Avg / request</p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums text-text-main">{fmtCost(avgCost)}</p>
            <p className="text-[10px] text-text-muted">
              {fmtFull(requests ? Math.round((prompt + output) / requests) : 0)} tok avg
            </p>
          </div>
        </div>

        <ul className="divide-y divide-border-subtle">
          <InsightRow
            icon="leaderboard"
            label="Top model"
            value={modelName}
            sub={topModel ? fmtCost(topModel[1]?.cost || 0) : ""}
          />
          <InsightRow
            icon="dns"
            label="Top provider"
            value={providerName}
            sub={topProvider ? fmtCost(topProvider[1]?.cost || 0) : ""}
          />
          <InsightRow
            icon="person"
            label="Top account"
            value={accountName}
            sub={topAccount ? fmtCost(topAccount[1]?.cost || 0) : ""}
          />
          <InsightRow
            icon="hourglass_top"
            label="Active now"
            value={`${s.activeRequests?.length || 0} running`}
            sub={s.errorProvider ? `error: ${s.errorProvider}` : ""}
          />
        </ul>

        {s.errorProvider && (
          <div className="mt-2 flex items-start gap-2 rounded-lg border border-danger/25 bg-danger/10 px-2.5 py-2 text-[11px] text-danger">
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              warning
            </span>
            <span className="min-w-0 break-words">
              Provider <strong>{s.errorProvider}</strong> reported an error recently.
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
