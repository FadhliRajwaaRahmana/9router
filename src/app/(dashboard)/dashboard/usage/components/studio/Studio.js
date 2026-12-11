"use client";

import { useCallback, useMemo, useState } from "react";
import Card from "@/shared/components/Card";
import Toolbar from "./Toolbar";
import KpiBand from "./KpiBand";
import FlowPanel from "./FlowPanel";
import LiveRail from "./LiveRail";
import BreakdownPanel from "./BreakdownPanel";
import HeatPanel from "./HeatPanel";
import InsightsPanel from "./InsightsPanel";
import { buildProviderColors, providerCss } from "../stack/providerColor";

/**
 * Studio — tata letak halaman Usage versi console.
 *
 * Bedanya dengan tumpukan lama bukan sekadar gaya: di sini semua dimensi
 * tampil SEKAliGUS (KPI, aliran, live, rincian, jam sibuk), dan satu pilihan
 * "basis" (biaya ↔ token) mengubah angka di seluruh panel. Tujuannya satu
 * layar yang bisa dijawab tanpa berpindah tab: berapa, ke mana, siapa, kapan.
 */
export default function Studio({
  period,
  stats,
  loading,
  failure,
  onRetry,
  chart,
  live,
  nodeNames,
  now,
}) {
  // Satu basis untuk semua panel — angka biaya dan token tidak pernah
  // dibandingkan sebagai dua sumbu di grafik yang sama.
  const [metric, setMetric] = useState("cost");
  const [query, setQuery] = useState("");

  const colorMap = useMemo(() => {
    const ids = Object.keys(stats?.byProvider || {}).map((id) => nodeNames?.[id] || id);
    return buildProviderColors(ids);
  }, [stats, nodeNames]);

  const colorOf = useCallback(
    (providerId, tone = "solid") => {
      const label = nodeNames?.[providerId] || providerId;
      return providerCss(colorMap.get(label)?.hue ?? null, { tone });
    },
    [colorMap, nodeNames],
  );

  if (loading) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-live="polite">
        <div className="h-[74px] animate-pulse rounded-2xl border border-border bg-surface" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-[104px] animate-pulse rounded-2xl border border-border bg-surface" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="h-[320px] animate-pulse rounded-2xl border border-border bg-surface xl:col-span-8" />
          <div className="h-[320px] animate-pulse rounded-2xl border border-border bg-surface xl:col-span-4" />
        </div>
      </div>
    );
  }

  if (failure || !stats) {
    return (
      <Card className="flex flex-col items-center gap-3 py-12 text-center">
        <span className="material-symbols-outlined text-[28px] text-danger" aria-hidden="true">
          error
        </span>
        <p className="text-sm font-medium text-text-main">Usage data could not be loaded</p>
        <p className="max-w-sm text-xs text-text-muted">
          The stream or the stats endpoint did not answer for this period. Retrying
          keeps the current period; nothing is reset.
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-1 rounded-lg border border-border bg-bg-subtle px-3 py-1.5 text-xs font-medium text-text-main transition-colors hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/45"
        >
          Retry
        </button>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Toolbar
        period={period}
        metric={metric}
        onMetricChange={setMetric}
        query={query}
        onQueryChange={setQuery}
        activeCount={live?.activeRequests?.length || 0}
        now={now}
      />

      <KpiBand stats={stats} chart={chart} metric={metric} />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-8">
          <FlowPanel stats={stats} chart={chart} metric={metric} period={period} />
        </div>
        <div className="min-w-0 xl:col-span-4">
          <LiveRail live={live} buckets={stats.last10Minutes} now={now} nodeNames={nodeNames} />
        </div>

        <div className="min-w-0 xl:col-span-8">
          <BreakdownPanel
            stats={stats}
            metric={metric}
            query={query}
            nodeNames={nodeNames}
            colorOf={colorOf}
            period={period}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-4 xl:col-span-4">
          <InsightsPanel stats={stats} />
          <HeatPanel chart={chart} period={period} metric={metric} />
        </div>
      </div>
    </div>
  );
}
