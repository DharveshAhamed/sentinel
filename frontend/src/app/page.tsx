"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchHealthStatus, type HealthStatus } from "@/lib/api";

export default function HomePage() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const checkHealth = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchHealthStatus();
      setHealth(result.data);
      setLatencyMs(result.latencyMs);
    } catch (err) {
      setHealth(null);
      setLatencyMs(null);
      setError(
        err instanceof Error
          ? err.message
          : "Unable to reach the Sentinel FastAPI backend."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void checkHealth();
  }, [checkHealth]);

  const isHealthy = health?.status === "healthy";

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-6 py-12">
      <div className="mx-auto max-w-3xl space-y-8">
        <header className="flex items-center justify-between border-b border-slate-800 pb-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-cyan-400">
              Phase 1 · Project Foundation
            </p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight">
              Sentinel
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Autonomous AI Security Workforce for Software Development
            </p>
          </div>
          <button
            type="button"
            onClick={() => void checkHealth()}
            disabled={loading}
            className="rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-medium text-slate-200 transition hover:border-cyan-500 hover:text-white disabled:opacity-50"
          >
            {loading ? "Checking..." : "Re-check Status"}
          </button>
        </header>

        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">System Connectivity</h2>
            <span
              className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ${
                loading
                  ? "bg-slate-800 text-slate-300"
                  : isHealthy
                    ? "bg-emerald-500/15 text-emerald-400"
                    : "bg-rose-500/15 text-rose-400"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  loading
                    ? "bg-slate-400"
                    : isHealthy
                      ? "bg-emerald-400"
                      : "bg-rose-400"
                }`}
              />
              {loading
                ? "Checking"
                : isHealthy
                  ? "All Systems Operational"
                  : "Connection Issue"}
            </span>
          </div>

          {error && (
            <div className="mt-4 rounded-lg border border-rose-500/40 bg-rose-950/40 p-4 text-sm text-rose-200">
              <p className="font-medium">Backend unreachable</p>
              <p className="mt-1 text-rose-300/90">{error}</p>
            </div>
          )}

          {health && (
            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
                <p className="text-xs uppercase tracking-wider text-slate-400">
                  FastAPI Backend
                </p>
                <p className="mt-2 text-lg font-semibold text-emerald-400">
                  {health.service} v{health.version}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Environment: {health.environment} · Latency: {latencyMs} ms
                </p>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
                <p className="text-xs uppercase tracking-wider text-slate-400">
                  PostgreSQL / Supabase
                </p>
                <p
                  className={`mt-2 text-lg font-semibold ${
                    health.database === "connected"
                      ? "text-emerald-400"
                      : "text-rose-400"
                  }`}
                >
                  {health.database === "connected" ? "Connected" : "Disconnected"}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  {health.database_error
                    ? `Error: ${health.database_error}`
                    : `Verified at ${new Date(health.timestamp).toLocaleTimeString()}`}
                </p>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
