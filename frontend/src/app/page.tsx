"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  clearStoredToken,
  fetchCurrentUser,
  fetchHealthStatus,
  getStoredToken,
  type HealthStatus,
  type UserProfile,
} from "@/lib/api";

const NAV_ITEMS = [
  { label: "Dashboard", active: true, phase: null },
  { label: "Repositories", active: false, phase: "Phase 2" },
  { label: "Scan History", active: false, phase: "Phase 3" },
  { label: "Vulnerabilities", active: false, phase: "Phase 3" },
  { label: "AI Workforce", active: false, phase: "Phase 4" },
  { label: "Remediation", active: false, phase: "Phase 5" },
  { label: "Reports", active: false, phase: "Phase 4" },
  { label: "Settings", active: false, phase: "Phase 2" },
];

export default function DashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      router.replace("/login");
      return;
    }

    setLoading(true);
    try {
      const [profile, healthRes] = await Promise.all([
        fetchCurrentUser(token),
        fetchHealthStatus(),
      ]);
      setUser(profile);
      setHealth(healthRes.data);
      setLatencyMs(healthRes.latencyMs);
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

  function handleSignOut() {
    clearStoredToken();
    router.replace("/login");
  }

  if (loading || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400">
        Loading Sentinel workspace...
      </main>
    );
  }

  const activeOrg = user.organizations[0];
  const isHealthy = health?.status === "healthy";

  return (
    <div className="flex min-h-screen bg-slate-950 text-slate-100">
      <aside className="hidden w-64 flex-col border-r border-slate-800 bg-slate-900/50 p-5 md:flex">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-cyan-400">
            Sentinel
          </p>
          <p className="mt-1 text-xs text-slate-400">
            AI Security Workforce
          </p>
        </div>

        <nav className="mt-8 flex-1 space-y-1">
          {NAV_ITEMS.map((item) => (
            <div
              key={item.label}
              className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm ${
                item.active
                  ? "bg-cyan-500/15 font-medium text-cyan-300"
                  : "text-slate-400"
              }`}
            >
              <span>{item.label}</span>
              {item.phase && (
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                  {item.phase}
                </span>
              )}
            </div>
          ))}
        </nav>

        <div className="border-t border-slate-800 pt-4">
          <p className="truncate text-sm font-medium text-slate-200">{user.name}</p>
          <p className="truncate text-xs text-slate-400">{user.email}</p>
          <button
            type="button"
            onClick={handleSignOut}
            className="mt-3 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-rose-500/60 hover:text-rose-300"
          >
            Sign Out
          </button>
        </div>
      </aside>

      <main className="flex-1 px-6 py-8 md:px-10">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-cyan-400">
              {activeOrg ? `${activeOrg.name} · ${activeOrg.role}` : "Workspace"}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">
              Security Overview
            </h1>
          </div>

          <div className="flex items-center gap-3">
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
          </div>
        </header>

        <section className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: "Connected Repositories", value: "0", note: "Ready for Phase 2" },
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
          <h2 className="text-base font-semibold">Phase 1 Foundation Complete</h2>
          <p className="mt-2 text-sm text-slate-400">
            Authentication, organization isolation, PostgreSQL schema (13 tables), and
            live FastAPI communication are operational. Next milestone: connect your
            GitHub repositories in Phase 2.
          </p>
        </section>
      </main>
    </div>
  );
}
