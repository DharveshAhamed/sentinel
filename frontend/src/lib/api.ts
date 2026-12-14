export interface HealthStatus {
  status: "healthy" | "degraded";
  service: string;
  version: string;
  environment: string;
  database: "connected" | "disconnected";
  database_error: string | null;
  timestamp: string;
}

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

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
