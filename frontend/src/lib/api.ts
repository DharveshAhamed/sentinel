export interface HealthStatus {
  status: "healthy" | "degraded";
  service: string;
  version: string;
  environment: string;
  database: "connected" | "disconnected";
  database_error: string | null;
  timestamp: string;
}

export interface OrganizationSummary {
  id: string;
  name: string;
  role: string;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  created_at: string;
  organizations: OrganizationSummary[];
}

export interface AuthTokenResponse {
  access_token: string;
  token_type: "bearer";
  user: UserProfile;
}

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

const TOKEN_STORAGE_KEY = "sentinel_access_token";

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
}

export function clearStoredToken(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(TOKEN_STORAGE_KEY);
}

async function parseError(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { detail?: string };
    if (typeof data.detail === "string") return data.detail;
  } catch {
    // Ignore non-JSON error body
  }
  return `Request failed (HTTP ${response.status})`;
}

export async function fetchHealthStatus(): Promise<{
  data: HealthStatus;
  latencyMs: number;
}> {
  const start = performance.now();
  const response = await fetch(`${API_BASE_URL}/api/health`, {
    cache: "no-store",
  });
  const latencyMs = Math.round(performance.now() - start);

  let payload: HealthStatus;
  try {
    payload = (await response.json()) as HealthStatus;
  } catch {
    throw new Error(`Backend returned non-JSON response (HTTP ${response.status})`);
  }

  return { data: payload, latencyMs };
}

export async function registerUser(input: {
  name: string;
  email: string;
  password: string;
  organization_name?: string;
}): Promise<AuthTokenResponse> {
  const response = await fetch(`${API_BASE_URL}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: input.name,
      email: input.email,
      password: input.password,
      organization_name: input.organization_name || undefined,
    }),
  });
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as AuthTokenResponse;
}

export async function loginUser(input: {
  email: string;
  password: string;
}): Promise<AuthTokenResponse> {
  const response = await fetch(`${API_BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as AuthTokenResponse;
}

export async function fetchCurrentUser(token: string): Promise<UserProfile> {
  const response = await fetch(`${API_BASE_URL}/api/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as UserProfile;
}

export interface GitHubInstallUrl {
  install_url: string;
  app_slug: string;
}

export interface GitHubRemoteRepository {
  github_repository_id: number;
  name: string;
  full_name: string;
  default_branch: string;
  private: boolean;
  html_url: string;
}

export interface ConnectedRepository {
  id: string;
  organization_id: string;
  github_repository_id: number;
  name: string;
  full_name: string;
  default_branch: string;
  installation_id: number | null;
  connected_at: string;
}

export interface CommitSummary {
  sha: string;
  message: string;
  author: string;
  committed_at: string | null;
}

export interface RepositoryDetail extends ConnectedRepository {
  latest_commit: CommitSummary | null;
}

export async function fetchGitHubInstallUrl(
  token: string
): Promise<GitHubInstallUrl> {
  const response = await fetch(
    `${API_BASE_URL}/api/repositories/github/install-url`,
    {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    }
  );
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as GitHubInstallUrl;
}

export async function fetchInstallationRepositories(
  token: string,
  installationId: number
): Promise<GitHubRemoteRepository[]> {
  const response = await fetch(
    `${API_BASE_URL}/api/repositories/github/installations/${installationId}/repos`,
    {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    }
  );
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as GitHubRemoteRepository[];
}

export async function fetchConnectedRepositories(
  token: string
): Promise<ConnectedRepository[]> {
  const response = await fetch(`${API_BASE_URL}/api/repositories`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as ConnectedRepository[];
}

export async function connectRepository(
  token: string,
  payload: {
    organization_id: string;
    installation_id: number;
    github_repository_id: number;
  }
): Promise<ConnectedRepository> {
  const response = await fetch(`${API_BASE_URL}/api/repositories/connect`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as ConnectedRepository;
}

export async function fetchRepositoryDetail(
  token: string,
  repositoryId: string
): Promise<RepositoryDetail> {
  const response = await fetch(
    `${API_BASE_URL}/api/repositories/${repositoryId}`,
    {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    }
  );
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as RepositoryDetail;
}

export interface ScanRecord {
  id: string;
  repository_id: string;
  repository_name: string | null;
  commit_sha: string;
  branch: string;
  status: string;
  started_at: string | null;
  completed_at: string | null;
  findings_count: number;
  critical_count: number;
  high_count: number;
  medium_count: number;
  low_count: number;
}

export interface VulnerabilityRecord {
  id: string;
  scan_id: string;
  rule_id: string;
  title: string;
  description: string;
  severity: string;
  affected_file: string;
  line_number: number | null;
  evidence: Record<string, unknown> | null;
  confidence: string;
  status: string;
}

export async function startRepositoryScan(
  token: string,
  repositoryId: string,
  branch?: string
): Promise<ScanRecord> {
  const response = await fetch(`${API_BASE_URL}/api/scans`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      repository_id: repositoryId,
      branch: branch || null,
    }),
  });
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as ScanRecord;
}

export async function fetchScans(token: string): Promise<ScanRecord[]> {
  const response = await fetch(`${API_BASE_URL}/api/scans`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as ScanRecord[];
}

export async function fetchScanFindings(
  token: string,
  scanId: string
): Promise<VulnerabilityRecord[]> {
  const response = await fetch(`${API_BASE_URL}/api/scans/${scanId}/findings`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as VulnerabilityRecord[];
}

export async function fetchVulnerabilities(
  token: string,
  severity?: string
): Promise<VulnerabilityRecord[]> {
  const query = severity ? `?severity=${encodeURIComponent(severity)}` : "";
  const response = await fetch(`${API_BASE_URL}/api/vulnerabilities${query}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as VulnerabilityRecord[];
}

export interface AgentRecord {
  id: string;
  name: string;
  agent_type: string;
  description: string;
  enabled: boolean;
}

export interface AgentTaskRecord {
  id: string;
  scan_id: string;
  agent_id: string;
  agent_name: string | null;
  agent_type: string | null;
  task_status: string;
  input_data: Record<string, unknown> | null;
  output_data: Record<string, unknown> | null;
  started_at: string | null;
  completed_at: string | null;
}

export interface AgentLogRecord {
  id: string;
  task_id: string;
  log_level: string;
  message: string;
  created_at: string;
}

export interface ReportRecord {
  id: string;
  scan_id: string;
  report_type: string;
  report_data: {
    executive_summary?: string;
    risk_posture?: string;
    key_findings_summary?: string[];
    recommended_next_steps?: string[];
    findings_analyzed?: number;
    [key: string]: unknown;
  };
  created_at: string;
}

export interface WorkforceRunResponse {
  scan_id: string;
  status: string;
  message: string;
}

export async function fetchAgents(token: string): Promise<AgentRecord[]> {
  const response = await fetch(`${API_BASE_URL}/api/agents`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as AgentRecord[];
}

export async function runAiWorkforce(
  token: string,
  scanId: string
): Promise<WorkforceRunResponse> {
  const response = await fetch(`${API_BASE_URL}/api/agents/scans/${scanId}/run`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as WorkforceRunResponse;
}

export async function fetchAgentTasks(
  token: string,
  scanId?: string | null
): Promise<AgentTaskRecord[]> {
  const query = scanId ? `?scan_id=${encodeURIComponent(scanId)}` : "";
  const response = await fetch(`${API_BASE_URL}/api/agents/tasks${query}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as AgentTaskRecord[];
}

export async function fetchTaskLogs(
  token: string,
  taskId: string
): Promise<AgentLogRecord[]> {
  const response = await fetch(`${API_BASE_URL}/api/agents/tasks/${taskId}/logs`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as AgentLogRecord[];
}

export async function fetchReports(token: string): Promise<ReportRecord[]> {
  const response = await fetch(`${API_BASE_URL}/api/reports`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as ReportRecord[];
}

export interface ApprovalRecord {
  id: string;
  remediation_id: string;
  user_id: string;
  user_name: string | null;
  decision: string;
  approved_at: string;
}

export interface ValidationResultRecord {
  id: string;
  remediation_id: string;
  test_status: string;
  scanner_status: string;
  test_output: string | null;
  created_at: string;
}

export interface RemediationProposalRecord {
  id: string;
  vulnerability_id: string;
  vulnerability_title: string;
  vulnerability_severity: string;
  affected_file: string;
  line_number: number | null;
  original_code: string;
  proposed_patch: string;
  explanation: string;
  status: string;
  version_number: number;
  created_at: string;
  approvals: ApprovalRecord[];
  validations: ValidationResultRecord[];
}


export async function fetchRemediations(
  token: string,
  statusFilter?: string
): Promise<RemediationProposalRecord[]> {
  const query =
    statusFilter && statusFilter !== "all"
      ? `?status=${encodeURIComponent(statusFilter)}`
      : "";
  const response = await fetch(`${API_BASE_URL}/api/remediation${query}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as RemediationProposalRecord[];
}

export async function proposeRemediation(
  token: string,
  vulnerabilityId: string
): Promise<RemediationProposalRecord> {
  const response = await fetch(
    `${API_BASE_URL}/api/remediation/${vulnerabilityId}/propose`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as RemediationProposalRecord;
}

export async function decideRemediation(
  token: string,
  remediationId: string,
  decision: "approved" | "rejected"
): Promise<RemediationProposalRecord> {
  const response = await fetch(
    `${API_BASE_URL}/api/remediation/${remediationId}/approve`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ decision }),
    }
  );
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as RemediationProposalRecord;
}

export async function validateRemediation(
  token: string,
  remediationId: string
): Promise<RemediationProposalRecord> {
  const response = await fetch(
    `${API_BASE_URL}/api/remediation/${remediationId}/validate`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as RemediationProposalRecord;
}
