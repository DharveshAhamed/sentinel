"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import {
  clearStoredToken,
  decideRemediation,
  fetchCurrentUser,
  fetchRemediations,
  getStoredToken,
  proposeRemediation,
  validateRemediation,
  type RemediationProposalRecord,
  type UserProfile,
} from "@/lib/api";

const STATUS_FILTERS = [
  "all",
  "pending",
  "approved",
  "validated",
  "validation_failed",
  "needs_review",
  "rejected",
] as const;

function statusBadge(status: string): string {
  switch (status.toLowerCase()) {
    case "validated":
      return "bg-cyan-500/20 text-cyan-300 border-cyan-500/40";
    case "approved":
      return "bg-emerald-500/20 text-emerald-300 border-emerald-500/40";
    case "rejected":
    case "validation_failed":
      return "bg-rose-500/20 text-rose-300 border-rose-500/40";
    default:
      return "bg-amber-500/20 text-amber-300 border-amber-500/40";
  }
}

export default function RemediationPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [proposals, setProposals] = useState<RemediationProposalRecord[]>([]);
  const [selected, setSelected] = useState<RemediationProposalRecord | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [validating, setValidating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadProposals = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      router.replace("/login");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [profile, list] = await Promise.all([
        fetchCurrentUser(token),
        fetchRemediations(token),
      ]);
      setUser(profile);
      setProposals(list);
      if (list.length > 0) {
        setSelected((prev) => list.find((p) => p.id === prev?.id) ?? list[0]);
      } else {
        setSelected(null);
      }
    } catch {
      clearStoredToken();
      router.replace("/login");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void loadProposals();
  }, [loadProposals]);

  async function handleDecision(decision: "approved" | "rejected") {
    const token = getStoredToken();
    if (!token || !selected) return;

    setActing(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await decideRemediation(token, selected.id, decision);
      setProposals((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setSelected(updated);
      setNotice(
        decision === "approved"
          ? `Approved remediation v${updated.version_number}. You can now run Sandbox Validation.`
          : `Rejected remediation v${updated.version_number}. You can regenerate a new version.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save decision.");
    } finally {
      setActing(false);
    }
  }

  async function handleRegenerate() {
    const token = getStoredToken();
    if (!token || !selected) return;

    setActing(true);
    setError(null);
    setNotice(null);
    try {
      const created = await proposeRemediation(token, selected.vulnerability_id);
      setProposals((prev) => [created, ...prev]);
      setSelected(created);
      setNotice(
        `Generated remediation v${created.version_number} via local qwen3:8b.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to regenerate remediation proposal. Is Ollama running?"
      );
    } finally {
      setActing(false);
    }
  }

  async function handleValidate() {
    const token = getStoredToken();
    if (!token || !selected) return;

    setValidating(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await validateRemediation(token, selected.id);
      setProposals((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setSelected(updated);
      setNotice(
        `Validation complete — status is now "${updated.status}". See the Sandbox Validation Report below.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Sandbox validation failed."
      );
    } finally {
      setValidating(false);
    }
  }

  if (loading || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400">
        Loading remediation proposals...
      </main>
    );
  }

  const visible =
    statusFilter === "all"
      ? proposals
      : proposals.filter((p) => p.status.toLowerCase() === statusFilter);

  const canValidate =
    selected !== null &&
    ["approved", "validation_failed", "needs_review", "validated"].includes(
      selected.status
    );

  return (
    <AppShell
      user={user}
      title="Remediation Review"
      headerRight={
        <button
          type="button"
          onClick={() => void loadProposals()}
          className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500"
        >
          Refresh
        </button>
      }
    >
      {error && (
        <div className="mb-6 rounded-lg border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {notice && (
        <div className="mb-6 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-4 py-3 text-sm text-emerald-200">
          {notice}
        </div>
      )}

      <div className="mb-6 flex flex-wrap items-center gap-2">
        {STATUS_FILTERS.map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium capitalize transition ${
              statusFilter === st
                ? "border-cyan-500 bg-cyan-500/15 text-cyan-300"
                : "border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200"
            }`}
          >
            {st.replace("_", " ")}
          </button>
        ))}
        <span className="ml-auto text-xs text-slate-400">
          {visible.length} proposal(s)
        </span>
      </div>

      {visible.length === 0 ? (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center text-sm text-slate-400">
          No remediation proposals match this filter. Open{" "}
          <Link href="/vulnerabilities" className="text-cyan-400 underline">
            Vulnerabilities
          </Link>{" "}
          to generate a fix.
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Proposal List */}
          <section className="space-y-3">
            {visible.map((prop) => {
              const isSelected = selected?.id === prop.id;
              return (
                <button
                  key={prop.id}
                  type="button"
                  onClick={() => setSelected(prop)}
                  className={`w-full rounded-xl border p-4 text-left transition ${
                    isSelected
                      ? "border-cyan-500 bg-slate-900"
                      : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize ${statusBadge(
                        prop.status
                      )}`}
                    >
                      {prop.status.replace("_", " ")}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      v{prop.version_number}
                    </span>
                  </div>
                  <p className="mt-2 text-sm font-semibold text-white">
                    {prop.vulnerability_title}
                  </p>
                  <p className="mt-1 truncate font-mono text-xs text-slate-400">
                    {prop.affected_file}
                    {prop.line_number ? `:${prop.line_number}` : ""}
                  </p>
                </button>
              );
            })}
          </section>

          {/* Side-by-Side Diff, Human Approval & Sandbox Validation */}
          <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 lg:col-span-2">
            {selected && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${statusBadge(
                          selected.status
                        )}`}
                      >
                        {selected.status.replace("_", " ")}
                      </span>
                      <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-300">
                        v{selected.version_number}
                      </span>
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-xs uppercase text-slate-300">
                        {selected.vulnerability_severity}
                      </span>
                    </div>
                    <h2 className="mt-2 text-lg font-semibold text-white">
                      {selected.vulnerability_title}
                    </h2>
                    <p className="mt-1 font-mono text-xs text-slate-400">
                      {selected.affected_file}
                      {selected.line_number ? `:${selected.line_number}` : ""}
                    </p>
                  </div>

                  {/* Action Controls */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={acting || validating}
                      onClick={() => void handleDecision("approved")}
                      className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
                    >
                      Approve Fix
                    </button>
                    <button
                      type="button"
                      disabled={acting || validating}
                      onClick={() => void handleDecision("rejected")}
                      className="rounded-lg border border-rose-500/50 bg-rose-500/15 px-3.5 py-1.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/25 disabled:opacity-50"
                    >
                      Reject
                    </button>
                    {canValidate && (
                      <button
                        type="button"
                        disabled={acting || validating}
                        onClick={() => void handleValidate()}
                        className="rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
                      >
                        {validating
                          ? "Validating in Sandbox..."
                          : "Run Sandbox Validation"}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={acting || validating}
                      onClick={() => void handleRegenerate()}
                      className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-500 disabled:opacity-50"
                    >
                      {acting ? "Working..." : "Regenerate Version"}
                    </button>
                  </div>
                </div>

                {/* Before vs. After Side-by-Side Comparison */}
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-rose-300">
                      Original Code (Before)
                    </p>
                    <pre className="max-h-72 overflow-auto rounded-lg border border-rose-500/30 bg-rose-950/20 p-3 font-mono text-xs leading-relaxed text-rose-100">
                      {selected.original_code}
                    </pre>
                  </div>
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-emerald-300">
                      Proposed Secure Patch (After)
                    </p>
                    <pre className="max-h-72 overflow-auto rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-3 font-mono text-xs leading-relaxed text-emerald-100">
                      {selected.proposed_patch}
                    </pre>
                  </div>
                </div>

                {/* AI Explanation */}
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
                    AI Security Explanation & Trade-Offs
                  </h3>
                  <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-300">
                    {selected.explanation}
                  </p>
                </div>

                {/* Sandbox Validation Reports */}
                <div className="border-t border-slate-800 pt-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
                    Sandbox Validation Reports
                  </h3>
                  {selected.validations.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">
                      {canValidate
                        ? "Ready for validation. Click Run Sandbox Validation above to compare before/after security scans and run tests in Docker."
                        : "Approve this fix first to unlock isolated Docker sandbox validation."}
                    </p>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {selected.validations.map((val) => (
                        <div
                          key={val.id}
                          className="rounded-lg border border-slate-800 bg-slate-950 p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2">
                              <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-slate-200">
                                Scanner: {val.scanner_status}
                              </span>
                              <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-slate-200">
                                Tests: {val.test_status}
                              </span>
                            </div>
                            <span className="text-slate-500">
                              {new Date(val.created_at).toLocaleString()}
                            </span>
                          </div>
                          {val.test_output && (
                            <pre className="mt-3 max-h-56 overflow-auto rounded border border-slate-800 bg-slate-900/70 p-3 font-mono text-[11px] text-slate-300">
                              {val.test_output}
                            </pre>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Approval Audit Trail */}
                <div className="border-t border-slate-800 pt-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Human Approval Audit Trail
                  </h3>
                  {selected.approvals.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">
                      Awaiting explicit developer decision. No code will be modified
                      without approval.
                    </p>
                  ) : (
                    <div className="mt-2 space-y-2">
                      {selected.approvals.map((appr) => (
                        <div
                          key={appr.id}
                          className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs"
                        >
                          <span className="text-slate-200">
                            <strong>{appr.user_name ?? "Developer"}</strong> marked as{" "}
                            <span className="capitalize">{appr.decision}</span>
                          </span>
                          <span className="text-slate-500">
                            {new Date(appr.approved_at).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </AppShell>
  );
}
