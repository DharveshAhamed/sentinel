"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import {
  clearStoredToken,
  fetchCurrentUser,
  fetchReports,
  getStoredToken,
  type ReportRecord,
  type UserProfile,
} from "@/lib/api";

function postureBadge(posture?: string): string {
  switch (posture?.toLowerCase()) {
    case "critical":
      return "bg-rose-500/20 text-rose-300 border-rose-500/40";
    case "elevated":
      return "bg-orange-500/20 text-orange-300 border-orange-500/40";
    case "moderate":
      return "bg-amber-500/20 text-amber-300 border-amber-500/40";
    default:
      return "bg-emerald-500/20 text-emerald-300 border-emerald-500/40";
  }
}

export default function ReportsPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [selected, setSelected] = useState<ReportRecord | null>(null);
  const [loading, setLoading] = useState(true);

  const loadReports = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      router.replace("/login");
      return;
    }

    setLoading(true);
    try {
      const [profile, reportList] = await Promise.all([
        fetchCurrentUser(token),
        fetchReports(token),
      ]);
      setUser(profile);
      setReports(reportList);
      if (reportList.length > 0) {
        setSelected(reportList[0]);
      }
    } catch {
      clearStoredToken();
      router.replace("/login");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  if (loading || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400">
        Loading security reports...
      </main>
    );
  }

  return (
    <AppShell user={user} title="Security Reports">
      {reports.length === 0 ? (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center text-sm text-slate-400">
          No reports generated yet. Deploy the AI Workforce on a completed scan in{" "}
          <Link href="/scans" className="text-cyan-400 underline">
            Scan History
          </Link>
          .
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <section className="space-y-3">
            {reports.map((rep) => {
              const isSelected = selected?.id === rep.id;
              return (
                <button
                  key={rep.id}
                  type="button"
                  onClick={() => setSelected(rep)}
                  className={`w-full rounded-xl border p-4 text-left transition ${
                    isSelected
                      ? "border-cyan-500 bg-slate-900"
                      : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase ${postureBadge(
                        rep.report_data.risk_posture
                      )}`}
                    >
                      {rep.report_data.risk_posture ?? "assessment"}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {new Date(rep.created_at).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="mt-2 line-clamp-2 text-xs text-slate-300">
                    {rep.report_data.executive_summary ?? "Security Assessment Report"}
                  </p>
                </button>
              );
            })}
          </section>

          <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 lg:col-span-2">
            {selected && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                  <div>
                    <p className="text-xs uppercase tracking-wider text-cyan-400">
                      AI Security Assessment Report
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      Generated {new Date(selected.created_at).toLocaleString()} ·{" "}
                      {selected.report_data.findings_analyzed ?? 0} finding(s) analyzed
                    </p>
                  </div>
                  <Link
                    href={`/vulnerabilities?scan_id=${selected.scan_id}`}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500"
                  >
                    Inspect Scan Findings
                  </Link>
                </div>

                <div>
                  <h2 className="text-sm font-semibold text-white">
                    Executive Summary
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-slate-300">
                    {selected.report_data.executive_summary}
                  </p>
                </div>

                {selected.report_data.key_findings_summary &&
                  selected.report_data.key_findings_summary.length > 0 && (
                    <div>
                      <h3 className="text-sm font-semibold text-white">
                        Key Findings
                      </h3>
                      <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-slate-300">
                        {selected.report_data.key_findings_summary.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                {selected.report_data.recommended_next_steps &&
                  selected.report_data.recommended_next_steps.length > 0 && (
                    <div>
                      <h3 className="text-sm font-semibold text-white">
                        Recommended Next Steps
                      </h3>
                      <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-slate-300">
                        {selected.report_data.recommended_next_steps.map((step, idx) => (
                          <li key={idx}>{step}</li>
                        ))}
                      </ul>
                    </div>
                  )}
              </div>
            )}
          </section>
        </div>
      )}
    </AppShell>
  );
}
