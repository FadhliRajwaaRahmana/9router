"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Studio from "./Studio";

/**
 * UsageStudioConnected — sumber data untuk halaman Usage versi Studio.
 *
 * Kontraknya sama dengan stack lama dan sengaja tidak diubah:
 *   · REST dipakai saat periode berubah.
 *   · SSE (/api/usage/stream) untuk pembaruan berjalan; payload membawa
 *     `period`-nya sendiri, jadi data periode lama tidak boleh menimpa yang
 *     sedang dilihat.
 *   · `statsPeriod` mencatat periode milik angka yang dipegang, supaya label
 *     periode baru tidak pernah menempel pada angka periode lama.
 *
 * Yang berbeda hanya bentuk tampilannya. Data, endpoint, dan aturan
 * kesegarannya tetap satu sumber dengan stack lama agar kedua tampilan tidak
 * pernah melaporkan angka yang berbeda.
 */
export default function UsageStudioConnected({ period }) {
  const [stats, setStats] = useState(null);
  const [statsPeriod, setStatsPeriod] = useState(null);
  const [chart, setChart] = useState([]);
  const [chartPeriod, setChartPeriod] = useState(null);
  const [live, setLive] = useState({ activeRequests: [], recentRequests: [], pending: 0, errorProvider: "" });
  const [nodeNames, setNodeNames] = useState({});
  const [failure, setFailure] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  // Detak lokal untuk elapsed/relatif di panel live. Angka token tetap milik
  // server; yang ditambahkan di sini hanya waktu, supaya panel tidak beku di
  // antara dua push.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const periodRef = useRef(period);
  useEffect(() => {
    periodRef.current = period;
  }, [period]);

  // Nama node kustom sekali saja — tidak berubah saat periode berganti.
  useEffect(() => {
    fetch("/api/provider-nodes")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data?.nodes) return;
        const map = {};
        for (const node of data.nodes) {
          if (node?.id && node?.name) map[node.id] = node.name;
        }
        setNodeNames(map);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const ac = new AbortController();
    const requested = period;

    fetch(`/api/usage/stats?period=${requested}`, { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) {
          if (periodRef.current === requested) setFailure(requested);
          return;
        }
        if (data.activeRequests !== undefined || data.recentRequests !== undefined) {
          setLive((prev) => ({
            activeRequests: data.activeRequests ?? prev.activeRequests,
            recentRequests: data.recentRequests ?? prev.recentRequests,
            pending: data.pending ?? prev.pending,
            errorProvider: data.errorProvider ?? prev.errorProvider,
          }));
        }
        setStats((prev) => ({
          ...(prev || {}),
          ...data,
          byProvider: data.byProvider ?? {},
          byModel: data.byModel ?? {},
          byAccount: data.byAccount ?? {},
          byApiKey: data.byApiKey ?? {},
          byEndpoint: data.byEndpoint ?? {},
          last10Minutes: data.last10Minutes ?? [],
        }));
        setStatsPeriod(requested);
        setFailure(null);
      })
      .catch((e) => {
        if (e?.name === "AbortError") return;
        if (periodRef.current === requested) setFailure(requested);
      });

    return () => ac.abort();
  }, [period, attempt]);

  useEffect(() => {
    const ac = new AbortController();
    const requested = period;

    fetch(`/api/usage/chart?period=${requested}`, { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        setChart(Array.isArray(data) ? data : []);
        setChartPeriod(requested);
      })
      .catch((e) => {
        if (e?.name === "AbortError") return;
        setChart([]);
        setChartPeriod(requested);
      });

    return () => ac.abort();
  }, [period, attempt]);

  useEffect(() => {
    const requested = period;
    const es = new EventSource(`/api/usage/stream?period=${encodeURIComponent(period)}`);

    es.onmessage = (e) => {
      let data;
      try {
        data = JSON.parse(e.data);
      } catch {
        return;
      }

      // Live tidak terikat periode: selalu diterima dari payload apa pun.
      if (data.activeRequests !== undefined || data.recentRequests !== undefined) {
        setLive((prev) => ({
          activeRequests: data.activeRequests ?? prev.activeRequests,
          recentRequests: data.recentRequests ?? prev.recentRequests,
          pending: data.pending ?? prev.pending,
          errorProvider: data.errorProvider ?? prev.errorProvider,
        }));
      }

      const current = periodRef.current;
      const isFullStats = data.totalRequests !== undefined && data.period === current;

      setStats((prev) => {
        if (!prev) return data;
        if (isFullStats) return { ...data };
        return {
          ...prev,
          activeRequests: data.activeRequests ?? prev.activeRequests,
          recentRequests: data.recentRequests ?? prev.recentRequests,
          errorProvider: data.errorProvider ?? prev.errorProvider,
          pending: data.pending ?? prev.pending,
          last10Minutes: data.last10Minutes ?? prev.last10Minutes,
        };
      });

      if (isFullStats) {
        setStatsPeriod(current);
        setFailure(null);
      }
    };

    // Penutupan yang disengaja (periode berganti) bukan kegagalan.
    es.onerror = () => {
      if (periodRef.current === requested) setFailure(requested);
    };

    return () => es.close();
  }, [period]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const ready = statsPeriod === period && stats != null;

  return (
    <Studio
      period={period}
      stats={ready ? stats : null}
      loading={!ready && !failure}
      failure={failure === period}
      onRetry={retry}
      chart={chartPeriod === period ? chart : []}
      live={live}
      nodeNames={nodeNames}
      now={now}
    />
  );
}
