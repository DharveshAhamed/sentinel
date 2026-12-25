"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import AppShell from "@/components/AppShell";
import {
  clearStoredToken,
  fetchAgents,
  fetchAgentTasks,
  fetchCurrentUser,
  fetchTaskLogs,
  getStoredToken,
  type AgentLogRecord,
  type AgentRecord,
  type AgentTaskRecord,
  type UserProfile,
} from "@/lib/api";

function taskBadge(status: string): string {
  switch (status) {
    case "completed":
      return "bg-emerald-500/15 text-emerald-400 border-emerald-500/30";
    case "running":
    case "queued":
      return "bg-cyan-500/15 text-cyan-300 border-cyan-500/30";
    case "failed":
      return "bg-rose-500/15 text-rose-400 border-rose-500/30";
    default:
      return "bg-slate-800 text-slate-400 border-slate-700";
  }
}

function formatDuration(start: string | null, end: string | null): string {
  if (!start || !end) return "—";
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function AgentsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const scanId = searchParams.get("scan_id");

  const [user, setUser] = useState<UserProfile | null>(null);
  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [tasks, setTasks] = useState<AgentTaskRecord[]>([]);
  const [selectedTask, setSelectedTask] = useState<AgentTaskRecord | null>(null);
  const [logs, setLogs] = useState<AgentLogRecord[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadWorkforce = useCallback(
    async (silent = false) => {
      const token = getStoredToken();
      if (!token) {
        router.replace("/login");
        return;
      }

      if (!silent) setLoading(true);
      setError(null);
      try {
        const [profile, agentList, taskList] = await Promise.all([
          user ? Promise.resolve(user) : fetchCurrentUser(token),
          fetchAgents(token),
          fetchAgentTasks(token, scanId),
        ]);
        setUser(profile);
        setAgents(agentList);
        setTasks(taskList);
      } catch (err) {
        if (!user) {
          clearStoredToken();
          router.replace("/login");
        } else {
          setError(
            err instanceof Error ? err.message : "Failed to load AI workforce."
          );
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [router, scanId, user]
  );

  useEffect(() => {
    void loadWorkforce(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanId]);

  useEffect(() => {
    const isRunning = tasks.some(
      (t) => t.task_status === "running" || t.task_status === "queued"
    );
    if (!isRunning) return;

    const timer = window.setInterval(() => {
      void loadWorkforce(true);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [tasks, loadWorkforce]);

  async function handleSelectTask(task: AgentTaskRecord) {
    const token = getStoredToken();
    if (!token) return;
    setSelectedTask(task);
    setLoadingLogs(true);
    try {
      const taskLogs = await fetchTaskLogs(token, task.id);
      setLogs(taskLogs);
    } catch {
      setLogs([]);
    } finally {
      setLoadingLogs(false);
    }
  }

  if (loading || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400">
        Loading AI workforce...
      </main>
    );
  }

  return (
    <AppShell
      user={user}
      title="AI Workforce"
      headerRight={
        <div className="flex items-center gap-2">
          {scanId && (
            <Link
              href="/agents"
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500"
            >
              All Scans
            </Link>
          )}
          <button
            type="button"
            onClick={() => void loadWorkforce(false)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500"
          >
            Refresh
          </button>
          <Link
            href="/reports"
            className="rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
          >
            View Reports
          </Link>
        </div>
      }
    >
      {error && (
        <div className="mb-6 rounded-lg border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {agents.map((agent) => {
          const latestTask = tasks.find((t) => t.agent_id === agent.id);
          const status = latestTask?.task_status ?? "idle";

          return (
            <div
              key={agent.id}
              className="rounded-xl border border-slate-800 bg-slate-900/60 p-5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-white">{agent.name}</p>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize ${taskBadge(
                    status
                  )}`}
                >
                  {status}
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                {agent.description}
              </p>
              <p className="mt-3 font-mono text-[11px] text-slate-500">
                Type: {agent.agent_type}
                {latestTask &&
                  ` · Last run: ${formatDuration(
                    latestTask.started_at,
                    latestTask.completed_at
                  )}`}
              </p>
            </div>
          );
        })}
      </section>

      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="space-y-3 lg:col-span-2">
          <h2 className="text-base font-semibold">Agent Execution Tasks</h2>
          {tasks.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-sm text-slate-400">
              No agent tasks yet. Go to{" "}
              <Link href="/scans" className="text-cyan-400 underline">
                Scan History
              </Link>{" "}
              and click <strong>Deploy AI Agents</strong> on a completed scan.
            </div>
          ) : (
            tasks.map((task) => {
              const isSelected = selectedTask?.id === task.id;
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => void handleSelectTask(task)}
                  className={`w-full rounded-xl border p-4 text-left transition ${
                    isSelected
                      ? "border-cyan-500 bg-slate-900"
                      : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-white">
                      {task.agent_name ?? task.agent_type ?? "AI Agent"}
                    </p>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium capitalize ${taskBadge(
                        task.task_status
                      )}`}
                    >
                      {task.task_status}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    Duration: {formatDuration(task.started_at, task.completed_at)}
                    {task.started_at &&
                      ` · Started ${new Date(task.started_at).toLocaleTimeString()}`}
                  </p>
                </button>
              );
            })
          )}
        </section>

        <aside className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          {selectedTask ? (
            <div className="space-y-4">
              <div>
                <p className="text-xs uppercase tracking-wider text-cyan-400">
                  Task Inspector
                </p>
                <h3 className="mt-1 text-sm font-semibold text-white">
                  {selectedTask.agent_name}
                </h3>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-400">Audit Logs</p>
                {loadingLogs ? (
                  <p className="mt-2 text-xs text-slate-500">Loading logs...</p>
                ) : logs.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">No logs recorded.</p>
                ) : (
                  <div className="mt-2 space-y-1.5">
                    {logs.map((entry) => (
                      <div
                        key={entry.id}
                        className="rounded border border-slate-800 bg-slate-950 p-2 font-mono text-[11px] text-slate-300"
                      >
                        <span className="text-cyan-400">[{entry.log_level}]</span>{" "}
                        {entry.message}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {selectedTask.output_data && (
                <div>
                  <p className="text-xs font-medium text-slate-400">
                    Structured Output
                  </p>
                  <pre className="mt-2 max-h-72 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-slate-300">
                    {JSON.stringify(selectedTask.output_data, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-slate-400">
              Select an agent task to inspect its audit logs and structured JSON
              output.
            </p>
          )}
        </aside>
      </div>
    </AppShell>
  );
}

export default function AgentsPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400">
          Loading AI workforce...
        </main>
      }
    >
      <AgentsContent />
    </Suspense>
  );
}
