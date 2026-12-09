export async function api(path: string, opts: { method?: string; body?: any; headers?: Record<string, string> } = {}) {
  const res = await fetch(path, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(opts.headers ?? {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let data: any = null;
  try { data = await res.json(); } catch { /* non-JSON error */ }
  return { status: res.status, ok: res.ok, data };
}

export class ApiError extends Error {
  status: number; data: any;
  constructor(status: number, data: any) { super(data?.error || `Request failed (${status})`); this.status = status; this.data = data; }
}

export async function call<T = any>(path: string, opts?: Parameters<typeof api>[1]): Promise<T> {
  const r = await api(path, opts);
  if (!r.ok) throw new ApiError(r.status, r.data);
  return r.data as T;
}

export const short = (s?: string | null, a = 6, b = 5) => (s ? (s.length > a + b + 1 ? `${s.slice(0, a)}…${s.slice(-b)}` : s) : '—');
export const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: d }) : '—');
