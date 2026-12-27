"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import AppShell from "@/components/AppShell";
import {
  clearStoredToken,
  fetchCurrentUser,
  fetchScanFindings,
  fetchVulnerabilities,
  getStoredToken,
  proposeRemediation,
  type UserProfile,
  type VulnerabilityRecord,
} from "@/lib/api";

const SEVERITY_FILTERS = ["all", "critical", "high", "medium", "low"] as const;

function severityBadge(severity: string): string {
  switch (severity.toLowerCase()) {
    case "critical":
      return "bg-rose-500/20 text-rose-300 border-rose-500/40";
    case "high":
      return "bg-orange-500/20 text-orange-300 border-orange-500/40";
    case "medium":
      return "bg-amber-500/20 text-amber-300 border-amber-500/40";
    default:
      return "bg-slate-800 text-slate-300 border-slate-700";
  }
}

function VulnerabilitiesContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const scanId = searchParams.get("scan_id");

  const [user, setUser] = useState<UserProfile | null>(null);
  const [findings, setFindings] = useState<VulnerabilityRecord[]>([]);
  const [severityFilter, setSeverityFilter] = useState<string>("all");
  const [selected, setSelected] = useState<VulnerabilityRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

    const [generatingFix, setGeneratingFix] = useState(false);

  async function handleGenerateFix(vulnerabilityId: string) {
    const token = getStoredToken();
    if (!token) return;
    setGeneratingFix(true);
    setError(null);
    try {
      await proposeRemediation(token, vulnerabilityId);
      router.push("/remediation");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to generate remediation fix. Is Ollama running?"
      );
    } finally {
      setGeneratingFix(false);
    }
  }


  const loadFindings = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      router.replace("/login");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [profile, items] = await Promise.all([
        fetchCurrentUser(token),
        scanId ? fetchScanFindings(token, scanId) : fetchVulnerabilities(token),
      ]);
      setUser(profile);
      setFindings(items);
    } catch (err) {
      if (!user) {
        clearStoredToken();
        router.replace("/login");
      } else {
        setError(
          err instanceof Error ? err.message : "Failed to load vulnerabilities."
        );
      }
    } finally {
      setLoading(false);
    }
  }, [router, scanId, user]);

  useEffect(() => {
    void loadFindings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanId]);

  if (loading || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400">
        Loading vulnerabilities...
      </main>
    );
  }

  const visibleFindings =
    severityFilter === "all"
      ? findings
      : findings.filter((f) => f.severity.toLowerCase() === severityFilter);

  return (
    <AppShell
      user={user}
      title={scanId ? "Scan Findings" : "Vulnerabilities"}
      headerRight={
        scanId ? (
          <Link
            href="/vulnerabilities"
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500"
          >
            Show All Findings
          </Link>
        ) : undefined
      }
    >
      {error && (
        <div className="mb-6 rounded-lg border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Severity Filter Bar */}
      <div className="mb-6 flex flex-wrap items-center gap-2">
        {SEVERITY_FILTERS.map((level) => (
          <button
            key={level}
            type="button"
            onClick={() => setSeverityFilter(level)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium capitalize transition ${
              severityFilter === level
                ? "border-cyan-500 bg-cyan-500/15 text-cyan-300"
                : "border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200"
            }`}
          >
            {level}
          </button>
        ))}
        <span className="ml-auto text-xs text-slate-400">
          Showing {visibleFindings.length} of {findings.length} finding(s)
        </span>
      </div>

      {visibleFindings.length === 0 ? (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center">
          <p className="text-sm text-slate-400">
            No vulnerabilities match this filter.
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Findings List */}
          <section className="space-y-3 lg:col-span-2">
            {visibleFindings.map((vuln) => {
              const scanner =
                typeof vuln.evidence?.scanner === "string"
                  ? vuln.evidence.scanner
                  : "scanner";
              const isSelected = selected?.id === vuln.id;

              return (
                <button
                  key={vuln.id}
                  type="button"
                  onClick={() => setSelected(vuln)}
                  className={`w-full rounded-xl border p-4 text-left transition ${
                    isSelected
                      ? "border-cyan-500 bg-slate-900"
                      : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase ${severityBadge(
                        vuln.severity
                      )}`}
                    >
                      {vuln.severity}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                      {scanner}
                    </span>
                  </div>
                  <p className="mt-2 text-sm font-semibold text-white">
                    {vuln.title}
                  </p>
                  <p className="mt-1 font-mono text-xs text-slate-400">
                    {vuln.affected_file}
                    {vuln.line_number ? `:${vuln.line_number}` : ""}
                  </p>
                </button>
              );
            })}
          </section>

          {/* Finding Evidence Inspector */}
          <aside className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            {selected ? (
              <div className="space-y-4">
                <div>
                  <p className="text-xs uppercase tracking-wider text-cyan-400">
                    Scanner Evidence
                  </p>
                  <h2 className="mt-1 text-base font-semibold text-white">
                    {selected.title}
                  </h2>
                  <p className="mt-1 font-mono text-xs text-slate-400">
                    Rule: {selected.rule_id}
                  </p>
                </div>

                <p className="text-sm leading-relaxed text-slate-300">
                  {selected.description}
                </p>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                    <p className="text-slate-400">Confidence</p>
                    <p className="mt-1 font-medium capitalize text-white">
                      {selected.confidence}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                    <p className="text-slate-400">Status</p>
                    <p className="mt-1 font-medium capitalize text-white">
                      {selected.status}
                    </p>
                  </div>
                </div>

                {selected.evidence && (
                  <div>
                    <p className="text-xs font-medium text-slate-400">
                      Technical Evidence (Redacted)
                    </p>
                    <pre className="mt-2 max-h-64 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-300">
                      {JSON.stringify(selected.evidence, null, 2)}
                    </pre>
                  </div>
                )}

                                <button
                  type="button"
                  disabled={generatingFix}
                  onClick={() => void handleGenerateFix(selected.id)}
                  className="w-full rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
                >
                  {generatingFix
                    ? "Generating Secure Patch via qwen3:8b..."
                    : "Generate AI Remediation Fix"}
                </button>

              </div>
            ) : (
              <p className="text-sm text-slate-400">
                Select a vulnerability from the list to inspect its scanner evidence,
                file location, and rule metadata.
              </p>
            )}
          </aside>
        </div>
      )}
    </AppShell>
  );
}

export default function VulnerabilitiesPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400">
          Loading vulnerabilities...
        </main>
      }
    >
      <VulnerabilitiesContent />
    </Suspense>
  );
}
