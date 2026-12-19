"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import {
  clearStoredToken,
  fetchConnectedRepositories,
  fetchCurrentUser,
  fetchHealthStatus,
  getStoredToken,
  type ConnectedRepository,
  type HealthStatus,
  type UserProfile,
} from "@/lib/api";

export default function DashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [repos, setRepos] = useState<ConnectedRepository[]>([]);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      router.replace("/login");
      return;
    }

    setLoading(true);
    try {
      const [profile, healthRes, connectedRepos] = await Promise.all([
        fetchCurrentUser(token),
        fetchHealthStatus(),
        fetchConnectedRepositories(token),
      ]);
      setUser(profile);
      setHealth(healthRes.data);
      setLatencyMs(healthRes.latencyMs);
      setRepos(connectedRepos);
    } catch {
      clearStoredToken();
      router.replace("/login");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  if (loading || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400">
        Loading Sentinel workspace...
      </main>
    );
  }

  const isHealthy = health?.status === "healthy";

  return (
    <AppShell
      user={user}
      title="Security Overview"
      headerRight={
        <>
          <span
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ${
              isHealthy
                ? "bg-emerald-500/15 text-emerald-400"
                : "bg-rose-500/15 text-rose-400"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                isHealthy ? "bg-emerald-400" : "bg-rose-400"
              }`}
            />
            {isHealthy
              ? `API + DB Connected (${latencyMs} ms)`
              : "Backend Degraded"}
          </span>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500"
          >
            Refresh
          </button>
        </>
      }
    >
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: "Connected Repositories",
            value: String(repos.length),
            note: repos.length > 0 ? "Synced via GitHub App" : "Connect your first repo",
          },
          { label: "Open Vulnerabilities", value: "0", note: "Scanners in Phase 3" },
          { label: "Active AI Agents", value: "0 / 6", note: "LangGraph in Phase 4" },
          { label: "Validated Fixes", value: "0", note: "Sandbox in Phase 6" },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-slate-800 bg-slate-900/60 p-5"
          >
            <p className="text-xs uppercase tracking-wider text-slate-400">
              {card.label}
            </p>
            <p className="mt-3 text-3xl font-bold text-white">{card.value}</p>
            <p className="mt-1 text-xs text-slate-500">{card.note}</p>
          </div>
        ))}
      </section>

      <section className="mt-8 rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">Connected Repositories</h2>
            <p className="mt-1 text-sm text-slate-400">
              {repos.length > 0
                ? `${repos.length} repository(s) connected to your workspace.`
                : "No GitHub repositories connected yet."}
            </p>
          </div>
          <Link
            href="/repositories"
            className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400"
          >
            Manage Repositories
          </Link>
        </div>
      </section>
    </AppShell>
  );
}
