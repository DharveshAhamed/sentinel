"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import {
  clearStoredToken,
  fetchCurrentUser,
  fetchScans,
  getStoredToken,
  runAiWorkforce,
  type ScanRecord,
  type UserProfile,
} from "@/lib/api";

function statusBadgeClass(status: string): string {
  switch (status) {
    case "completed":
      return "bg-emerald-500/15 text-emerald-400 border-emerald-500/30";
    case "running":
    case "queued":
      return "bg-cyan-500/15 text-cyan-300 border-cyan-500/30";
    case "failed":
      return "bg-rose-500/15 text-rose-400 border-rose-500/30";
    default:
      return "bg-slate-800 text-slate-300 border-slate-700";
  }
}

export default function ScansPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deployingScanId, setDeployingScanId] = useState<string | null>(null);


  const loadScans = useCallback(
    async (silent = false) => {
      const token = getStoredToken();
      if (!token) {
        router.replace("/login");
        return;
      }

      if (!silent) setLoading(true);
      setError(null);
      try {
        const [profile, scanList] = await Promise.all([
          user ? Promise.resolve(user) : fetchCurrentUser(token),
          fetchScans(token),
        ]);
        setUser(profile);
        setScans(scanList);
      } catch (err) {
        if (!user) {
          clearStoredToken();
          router.replace("/login");
        } else {
          setError(err instanceof Error ? err.message : "Failed to load scans.");
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [router, user]
  );

  async function handleDeployAgents(scanId: string) {
  const token = getStoredToken();
  if (!token) return;
  setDeployingScanId(scanId);
  setError(null);
  try {
    await runAiWorkforce(token, scanId);
    router.push(`/agents?scan_id=${scanId}`);
  } catch (err) {
    setError(
      err instanceof Error ? err.message : "Failed to deploy AI workforce."
    );
  } finally {
    setDeployingScanId(null);
  }
}


  useEffect(() => {
    void loadScans(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll every 4s only while a scan is queued or running
  useEffect(() => {
    const hasActiveScan = scans.some(
      (s) => s.status === "queued" || s.status === "running"
    );
    if (!hasActiveScan) return;

    const timer = window.setInterval(() => {
      void loadScans(true);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [scans, loadScans]);

  if (loading || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400">
        Loading scan history...
      </main>
    );
  }

  return (
    <AppShell
      user={user}
      title="Scan History"
      headerRight={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadScans(false)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500"
          >
            Refresh
          </button>
          <Link
            href="/repositories"
            className="rounded-lg bg-cyan-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
          >
            New Scan
          </Link>
        </div>
      }
    >
      {error && (
        <div className="mb-6 rounded-lg border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {scans.length === 0 ? (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center">
          <p className="text-sm text-slate-400">
            No scans have been run yet. Go to Repositories and click Scan Now.
          </p>
        </section>
      ) : (
        <section className="space-y-3">
          {scans.map((scan) => (
            <div
              key={scan.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5"
            >
              <div>
                <div className="flex items-center gap-3">
                  <p className="text-sm font-semibold text-white">
                    {scan.repository_name ?? scan.repository_id}
                  </p>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${statusBadgeClass(
                      scan.status
                    )}`}
                  >
                    {scan.status}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  Branch: <span className="text-slate-200">{scan.branch}</span> · Commit:{" "}
                  <span className="font-mono text-slate-200">
                    {scan.commit_sha.slice(0, 8)}
                  </span>
                  {scan.started_at && (
                    <> · Started {new Date(scan.started_at).toLocaleString()}</>
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-rose-500/15 px-2 py-1 text-xs font-medium text-rose-400">
                  {scan.critical_count} Critical
                </span>
                <span className="rounded bg-orange-500/15 px-2 py-1 text-xs font-medium text-orange-400">
                  {scan.high_count} High
                </span>
                <span className="rounded bg-amber-500/15 px-2 py-1 text-xs font-medium text-amber-300">
                  {scan.medium_count} Medium
                </span>
                <span className="rounded bg-slate-800 px-2 py-1 text-xs font-medium text-slate-300">
                  {scan.low_count} Low
                </span>

                <Link
                  href={`/vulnerabilities?scan_id=${scan.id}`}
                  className="ml-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-500"
                >
                  View Findings ({scan.findings_count})
                </Link>
                {scan.status === "completed" && (
  <button
    type="button"
    disabled={deployingScanId === scan.id}
    onClick={() => void handleDeployAgents(scan.id)}
    className="rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
  >
    {deployingScanId === scan.id ? "Deploying..." : "Deploy AI Agents"}
  </button>
)}

              </div>
            </div>
          ))}
        </section>
      )}
    </AppShell>
  );
}
