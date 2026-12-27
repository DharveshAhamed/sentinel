"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import {
  clearStoredToken,
  fetchAgents,
  fetchConnectedRepositories,
  fetchCurrentUser,
  fetchHealthStatus,
  fetchRemediations,
  fetchScans,
  fetchVulnerabilities,
  getStoredToken,
  type AgentRecord,
  type ConnectedRepository,
  type HealthStatus,
  type RemediationProposalRecord,
  type ScanRecord,
  type UserProfile,
  type VulnerabilityRecord,
} from "@/lib/api";

export default function DashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [repos, setRepos] = useState<ConnectedRepository[]>([]);
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [vulns, setVulns] = useState<VulnerabilityRecord[]>([]);
  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [remediations, setRemediations] = useState<RemediationProposalRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      router.replace("/login");
      return;
    }

    setLoading(true);
    try {
      const [
        profile,
        healthRes,
        connectedRepos,
        scanList,
        vulnList,
        agentList,
        remediationList,
      ] = await Promise.all([
        fetchCurrentUser(token),
        fetchHealthStatus(),
        fetchConnectedRepositories(token),
        fetchScans(token),
        fetchVulnerabilities(token),
        fetchAgents(token),
        fetchRemediations(token),
      ]);
      setUser(profile);
      setHealth(healthRes.data);
      setLatencyMs(healthRes.latencyMs);
      setRepos(connectedRepos);
      setScans(scanList);
      setVulns(vulnList);
      setAgents(agentList);
      setRemediations(remediationList);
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
  const openVulns = vulns.filter((v) => v.status === "open");
  const criticalCount = openVulns.filter((v) => v.severity === "critical").length;
  const highCount = openVulns.filter((v) => v.severity === "high").length;
  const validatedCount = remediations.filter((r) => r.status === "validated").length;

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
            note: `${scans.length} total scan(s) run`,
          },
          {
            label: "Open Vulnerabilities",
            value: String(openVulns.length),
            note: `${criticalCount} critical · ${highCount} high`,
          },
          {
            label: "Active AI Agents",
            value: `${agents.filter((a) => a.enabled).length} / ${agents.length || 6}`,
            note: "LangGraph + Ollama (qwen3:8b)",
          },
          {
            label: "Validated Fixes",
            value: String(validatedCount),
            note: `${remediations.length} total proposal(s)`,
          },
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
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Recent Scans</h2>
          <Link
            href="/scans"
            className="text-xs font-medium text-cyan-400 hover:text-cyan-300"
          >
            View all →
          </Link>
        </div>

        {scans.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">
            No scans yet. Head to Repositories to run your first security scan.
          </p>
        ) : (
          <div className="mt-4 space-y-2">
            {scans.slice(0, 5).map((scan) => (
              <Link
                key={scan.id}
                href={`/vulnerabilities?scan_id=${scan.id}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-4 py-3 text-sm transition hover:border-cyan-500/50"
              >
                <div>
                  <span className="font-medium text-white">
                    {scan.repository_name ?? scan.repository_id}
                  </span>
                  <span className="ml-2 text-xs text-slate-400">
                    ({scan.branch} · {scan.commit_sha.slice(0, 7)})
                  </span>
                </div>
                <span className="text-xs text-slate-300">
                  {scan.status} · {scan.findings_count} finding(s)
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </AppShell>
  );
}
