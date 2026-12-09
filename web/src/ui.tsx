import { createContext, useContext, useEffect, useState, ReactNode, useCallback } from 'react';
import { short } from './api';

export const Spinner = () => <span className="spin" role="status" aria-label="loading" />;

export function CopyBtn({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return <button className="copy" title="Copy" aria-label="Copy to clipboard" onClick={() => { navigator.clipboard?.writeText(text); setOk(true); setTimeout(() => setOk(false), 1200); }}>{ok ? '✓' : '⧉'}</button>;
}

export const Hash = ({ v, n = 8 }: { v?: string | null; n?: number }) => (v ? <span className="mono">{short(v, n, 6)}<CopyBtn text={v} /></span> : <span className="dim">—</span>);

export const Tx = ({ hash, base, label }: { hash?: string | null; base: string; label?: string }) =>
  hash ? <a className="mono" href={`${base}/transaction/${hash}`} target="_blank" rel="noreferrer">{label ?? short(hash, 8, 6)} ↗</a> : <span className="dim">—</span>;

export const Acct = ({ addr, base }: { addr?: string | null; base: string }) =>
  addr ? <a className="mono" href={`${base}/account/${addr}`} target="_blank" rel="noreferrer">{short(addr, 6, 6)} ↗</a> : <span className="dim">—</span>;

const Ctx = createContext<(m: string, bad?: boolean) => void>(() => {});
export const useToast = () => useContext(Ctx);
export function Toasts({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; m: string; bad?: boolean }[]>([]);
  const push = useCallback((m: string, bad?: boolean) => { const id = Math.random(); setItems((x) => [...x, { id, m, bad }]); setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 5200); }, []);
  return <Ctx.Provider value={push}>{children}<div className="toast" aria-live="polite">{items.map((i) => <div key={i.id} className={i.bad ? 'bad' : ''}>{i.m}</div>)}</div></Ctx.Provider>;
}

export function useNow(ms = 1000) {
  const [n, setN] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setN(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return n;
}

export function mmss(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}:${String(x).padStart(2, '0')}`;
}

export const STATE_PILL: Record<string, [string, string]> = {
  ACTIVE: ['acc', 'Watching flight'], SETTLING: ['acc', 'Settling'], DELAYED: ['ok', 'Delayed · paid out'], ON_TIME: ['', 'On time · no payout'], CANCELLED: ['warn', 'Cancelled · refunded'],
  NO_DATA: ['warn', 'No data · refunded'], SETTLEMENT_PENDING: ['warn', 'Settlement retrying'], REVIEW: ['warn', 'Under review'],
};
export const StatePill = ({ s }: { s: string }) => { const [c, t] = STATE_PILL[s] ?? ['', s]; return <span className={`pill ${c}`}>{t}</span>; };
