"use client";

import { FormEvent, Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AppShell from "@/components/AppShell";
import {
  clearStoredToken,
  connectRepository,
  fetchConnectedRepositories,
  fetchCurrentUser,
  fetchGitHubInstallUrl,
  fetchInstallationRepositories,
  fetchRepositoryDetail,
  getStoredToken,
  type ConnectedRepository,
  type GitHubRemoteRepository,
  type RepositoryDetail,
  type UserProfile,
  startRepositoryScan,
} from "@/lib/api";

function RepositoriesContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlInstallationId = searchParams.get("installation_id");

  const [user, setUser] = useState<UserProfile | null>(null);
  const [connectedRepos, setConnectedRepos] = useState<ConnectedRepository[]>([]);
  const [installationIdInput, setInstallationIdInput] = useState(
    urlInstallationId ?? ""
  );
  const [activeInstallationId, setActiveInstallationId] = useState<number | null>(
    urlInstallationId ? Number(urlInstallationId) : null
  );
  const [remoteRepos, setRemoteRepos] = useState<GitHubRemoteRepository[]>([]);
  const [selectedDetail, setSelectedDetail] = useState<RepositoryDetail | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [connectingRepoId, setConnectingRepoId] = useState<number | null>(null);
  const [inspectingRepoId, setInspectingRepoId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [scanningRepoId, setScanningRepoId] = useState<string | null>(null);


  const loadInitialData = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      router.replace("/login");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [profile, repos] = await Promise.all([
        fetchCurrentUser(token),
        fetchConnectedRepositories(token),
      ]);
      setUser(profile);
      setConnectedRepos(repos);
    } catch {
      clearStoredToken();
      router.replace("/login");
    } finally {
      setLoading(false);
    }
  }, [router]);

  const loadInstallationRepos = useCallback(async (installationId: number) => {
    const token = getStoredToken();
    if (!token) return;

    setLoadingRemote(true);
    setError(null);
    setNotice(null);
    try {
      const repos = await fetchInstallationRepositories(token, installationId);
      setRemoteRepos(repos);
      setActiveInstallationId(installationId);
    } catch (err) {
      setRemoteRepos([]);
      setError(
        err instanceof Error
          ? err.message
          : "Failed to load repositories from GitHub installation."
      );
    } finally {
      setLoadingRemote(false);
    }
  }, []);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  useEffect(() => {
    if (urlInstallationId && !Number.isNaN(Number(urlInstallationId))) {
      const parsed = Number(urlInstallationId);
      setInstallationIdInput(urlInstallationId);
      void loadInstallationRepos(parsed);
    }
  }, [urlInstallationId, loadInstallationRepos]);

  async function handleStartGitHubInstall() {
    const token = getStoredToken();
    if (!token) return;
    setError(null);
    try {
      const { install_url } = await fetchGitHubInstallUrl(token);
      window.location.href = install_url;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load GitHub install URL."
      );
    }
  }

  function handleLoadByInstallationId(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = Number(installationIdInput.trim());
    if (!Number.isInteger(parsed) || parsed <= 0) {
      setError("Enter a valid numeric GitHub installation ID.");
      return;
    }
    void loadInstallationRepos(parsed);
  }

  async function handleConnectRepo(remote: GitHubRemoteRepository) {
    const token = getStoredToken();
    const activeOrg = user?.organizations[0];
    if (!token || !activeOrg || !activeInstallationId) return;

    setConnectingRepoId(remote.github_repository_id);
    setError(null);
    setNotice(null);
    try {
      await connectRepository(token, {
        organization_id: activeOrg.id,
        installation_id: activeInstallationId,
        github_repository_id: remote.github_repository_id,
      });
      const updated = await fetchConnectedRepositories(token);
      setConnectedRepos(updated);
      setNotice(`Connected ${remote.full_name} to ${activeOrg.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect repository.");
    } finally {
      setConnectingRepoId(null);
    }
  }

  async function handleInspectRepo(repoId: string) {
    const token = getStoredToken();
    if (!token) return;

    setInspectingRepoId(repoId);
    setError(null);
    try {
      const detail = await fetchRepositoryDetail(token, repoId);
      setSelectedDetail(detail);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to fetch latest commit details."
      );
    } finally {
      setInspectingRepoId(null);
    }
  }

  async function handleStartScan(repo: ConnectedRepository) {
  const token = getStoredToken();
  if (!token) return;

  setScanningRepoId(repo.id);
  setError(null);
  setNotice(null);
  try {
    await startRepositoryScan(token, repo.id);
    setNotice(`Security scan queued for ${repo.full_name}. Redirecting to Scan History...`);
    router.push("/scans");
  } catch (err) {
    setError(err instanceof Error ? err.message : "Failed to start scan.");
  } finally {
    setScanningRepoId(null);
  }
}


  if (loading || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400">
        Loading repositories...
      </main>
    );
  }

  const connectedGitHubIds = new Set(
    connectedRepos.map((repo) => repo.github_repository_id)
  );

  return (
    <AppShell
      user={user}
      title="Repositories"
      headerRight={
        <button
          type="button"
          onClick={() => void handleStartGitHubInstall()}
          className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400"
        >
          Connect GitHub App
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

      {/* Load repos from an existing GitHub App installation */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <h2 className="text-base font-semibold">Import from GitHub App Installation</h2>
        <p className="mt-1 text-sm text-slate-400">
          Click <span className="text-slate-200">Connect GitHub App</span> above to
          install Sentinel on GitHub, or enter an existing Installation ID to browse
          accessible repositories.
        </p>

        <form
          onSubmit={handleLoadByInstallationId}
          className="mt-4 flex flex-wrap items-center gap-3"
        >
          <input
            type="text"
            value={installationIdInput}
            onChange={(e) => setInstallationIdInput(e.target.value)}
            placeholder="GitHub Installation ID (e.g. 12345678)"
            className="w-72 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loadingRemote}
            className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 transition hover:border-cyan-500 disabled:opacity-50"
          >
            {loadingRemote ? "Loading..." : "Load Repositories"}
          </button>
        </form>

        {remoteRepos.length > 0 && (
          <div className="mt-6 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Available in Installation #{activeInstallationId}
            </p>
            {remoteRepos.map((repo) => {
              const alreadyConnected = connectedGitHubIds.has(
                repo.github_repository_id
              );
              const isConnecting =
                connectingRepoId === repo.github_repository_id;

              return (
                <div
                  key={repo.github_repository_id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950/70 px-4 py-3"
                >
                  <div>
                    <p className="text-sm font-medium text-white">
                      {repo.full_name}
                    </p>
                    <p className="text-xs text-slate-400">
                      Branch: {repo.default_branch} ·{" "}
                      {repo.private ? "Private" : "Public"}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={alreadyConnected || isConnecting}
                    onClick={() => void handleConnectRepo(repo)}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                      alreadyConnected
                        ? "border border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                        : "bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                    }`}
                  >
                    {alreadyConnected
                      ? "Connected"
                      : isConnecting
                        ? "Connecting..."
                        : "Connect"}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Connected Repositories Table */}
      <section className="mt-8 rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <h2 className="text-base font-semibold">Connected Repositories</h2>
        {connectedRepos.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">
            No repositories connected yet. Load your GitHub installation above and
            click Connect.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {connectedRepos.map((repo) => (
              <div
                key={repo.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950/70 px-4 py-4"
              >
                <div>
                  <p className="text-sm font-semibold text-white">
                    {repo.full_name}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Default branch: <span className="text-slate-200">{repo.default_branch}</span>{" "}
                    · Connected {new Date(repo.connected_at).toLocaleDateString()}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={inspectingRepoId === repo.id}
                    onClick={() => void handleInspectRepo(repo.id)}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-500 disabled:opacity-50"
                  >
                    {inspectingRepoId === repo.id
                      ? "Fetching..."
                      : "Latest Commit"}
                  </button>
                  <button
  type="button"
  disabled={scanningRepoId === repo.id}
  onClick={() => void handleStartScan(repo)}
  className="rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
>
  {scanningRepoId === repo.id ? "Starting..." : "Scan Now"}
</button>

                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Live Latest Commit Detail Panel */}
      {selectedDetail && (
        <section className="mt-6 rounded-xl border border-cyan-500/30 bg-slate-900/80 p-6">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-cyan-300">
              Live GitHub Metadata · {selectedDetail.full_name}
            </h3>
            <button
              type="button"
              onClick={() => setSelectedDetail(null)}
              className="text-xs text-slate-400 hover:text-white"
            >
              Close
            </button>
          </div>

          {selectedDetail.latest_commit ? (
            <div className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
              <div>
                <p className="text-xs text-slate-400">Commit SHA</p>
                <p className="mt-1 font-mono text-xs text-emerald-400">
                  {selectedDetail.latest_commit.sha.slice(0, 12)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Author</p>
                <p className="mt-1 text-slate-200">
                  {selectedDetail.latest_commit.author}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Message</p>
                <p className="mt-1 truncate text-slate-200">
                  {selectedDetail.latest_commit.message}
                </p>
              </div>
            </div>
          ) : (
            <p className="mt-3 text-sm text-slate-400">
              Could not retrieve the latest commit for branch{" "}
              {selectedDetail.default_branch}.
            </p>
          )}
        </section>
      )}
    </AppShell>
  );
}

export default function RepositoriesPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400">
          Loading repositories...
        </main>
      }
    >
      <RepositoriesContent />
    </Suspense>
  );
}
