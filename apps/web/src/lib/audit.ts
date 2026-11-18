const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

function authHeaders() {
  const token = typeof window !== "undefined" ? localStorage.getItem("accessToken") : null;
  return token ? { Authorization: `Bearer ${token}` } : undefined;
}

async function get<T>(path: string, params: Record<string, string | undefined> = {}): Promise<T> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value);
  }
  const qs = query.toString();
  const res = await fetch(`${API_URL}${path}${qs ? `?${qs}` : ""}`, { headers: authHeaders() });
  if (res.status === 401 && typeof window !== "undefined") {
    localStorage.removeItem("accessToken");
    window.location.href = "/login";
    throw new Error("Sessão expirada");
  }
  if (!res.ok) throw new Error(`Erro ao carregar ${path} (${res.status})`);
  return res.json();
}

export interface AuditEntry {
  id: number;
  entityType: string;
  entityId: string;
  action: "create" | "update" | "delete" | "sync_conflict_resolved";
  beforeJson: unknown;
  afterJson: unknown;
  createdAt: string;
  userName: string | null;
}

export const getAuditLog = (filters: { entityType?: string; userId?: string; from?: string; to?: string }) =>
  get<AuditEntry[]>("/audit-log", filters);

export const getAuditEntityTypes = () => get<string[]>("/audit-log/entity-types");
