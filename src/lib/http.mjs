/** fetch with timeout, a User-Agent, and a tiny in-memory TTL cache. */
const cache = new Map();

export async function getJson(url, { ttlMs = 0, timeoutMs = 20000, headers = {} } = {}) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < ttlMs) return hit.v;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { 'user-agent': 'delay-desk/0.1', ...headers } });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} for ${url.split('?')[0]}`), { status: res.status });
    const v = await res.json();
    if (ttlMs) cache.set(url, { t: Date.now(), v });
    return v;
  } finally {
    clearTimeout(timer);
  }
}

export async function getText(url, { ttlMs = 0, timeoutMs = 20000 } = {}) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < ttlMs) return hit.v;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { 'user-agent': 'delay-desk/0.1' } });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} for ${url.split('?')[0]}`), { status: res.status });
    const v = await res.text();
    if (ttlMs) cache.set(url, { t: Date.now(), v });
    return v;
  } finally {
    clearTimeout(timer);
  }
}
