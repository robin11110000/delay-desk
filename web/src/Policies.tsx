import { useCallback, useEffect, useState } from 'react';
import { call } from './api';
import { Spinner, StatePill, Tx, Hash, mmss, useNow, useToast } from './ui';

export default function Policies({ status, account, highlight }: { status: any; account: string | null; highlight?: string }) {
  const [list, setList] = useState<any[] | null>(null);
  const [durable, setDurable] = useState(true);
  const [busy, setBusy] = useState('');
  const toast = useToast();
  const now = useNow();

  const load = useCallback(async () => {
    try { const r = await call(`/api/policies${account ? `?account=${account}` : ''}`); setList(r.policies); setDurable(r.durable); } catch { setList([]); }
  }, [account]);
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);

  async function check(id: string) {
    setBusy(id);
    try { await call(`/api/policies/${id}/check`, { method: 'POST', body: {} }); await load(); toast('Checked the aircraft just now.'); } catch (e: any) { toast(e.message, true); }
    setBusy('');
  }
  const ex = status?.explorer ?? '';

  return (
    <div className="grid">
      <div className="row sb"><h2 style={{ margin: 0 }}>{account ? 'Your policies' : 'Recent policies'}</h2><button className="btn ghost sm" onClick={load}>↻ Refresh</button></div>
      {!durable && <div className="alert warn">This deployment has no durable storage configured, so policies may disappear between requests. See Judge guide, “Deploy your own”.</div>}
      {list === null && <div className="skel" />}
      {list?.length === 0 && <div className="card"><p className="sub" style={{ margin: 0 }}>{account ? 'No cover yet. Buy a policy on the first tab and it will appear here.' : 'Connect a wallet to see your own policies.'}</p></div>}
      {list?.map((p) => {
        const left = p.terms.baselineArrivalMs - now;
        const s = p.samples ?? {};
        return (
          <div key={p.id} className="card" style={p.id === highlight ? { borderColor: 'var(--acc)' } : undefined}>
            <div className="row sb">
              <div><b style={{ fontSize: 18 }}>{p.flight.flight}</b> <span className="mut">{p.route.origin.iata} → {p.route.destination.iata}</span></div>
              <StatePill s={p.status} />
            </div>
            <dl className="kv" style={{ marginTop: 12 }}>
              <dt>Cover</dt><dd>Pays <b className="ok">{p.payout} {p.asset}</b> if it lands {p.terms.thresholdMin}+ min after the predicted arrival · you paid {p.premium} {p.asset}</dd>
              <dt>Predicted arrival</dt><dd>{new Date(p.terms.baselineArrivalMs).toLocaleTimeString()} {p.status === 'ACTIVE' && <span className="mut">· {left > 0 ? `in ${mmss(left)}` : 'due now, resolving as soon as the landing is observed'}</span>}</dd>
              {p.status === 'ACTIVE' && <><dt>Oracle</dt><dd>{(s['adsb-lol'] ?? 0)} samples from adsb.lol · {(s.opensky ?? 0)} from OpenSky{p.lastCheck && <span className="mut"> · {p.lastCheck.reason}</span>}</dd></>}
              {p.verdict && <><dt>Verdict</dt><dd><b>{p.verdict.state}</b>{p.verdict.delayMinutes != null && <> · {p.verdict.delayMinutes} min vs predicted</>} <span className="mut">— {p.verdict.reason}</span></dd>
                <dt>Measurements</dt><dd>{p.verdict.measurements.length ? p.verdict.measurements.map((m: any) => `${m.source}${m.inferred ? ' (inferred)' : ''}: ${m.delayMin > 0 ? '+' : ''}${m.delayMin} min`).join(' · ') : 'none'}</dd>
                <dt>Evidence hash</dt><dd><Hash v={p.verdict.evidenceHash} /></dd></>}
              {p.settlement && <><dt>Settlement</dt><dd>{p.settlement.kind === 'none' ? 'No payout owed.' : <>{p.settlement.kind} of {p.settlement.amount} {p.asset}: {p.settlement.executed ? <Tx hash={p.settlement.txHash} base={ex} /> : <span className="warn">retrying ({p.settlement.error})</span>}</>}</dd></>}
              <dt>On-chain trail</dt><dd className="row" style={{ gap: 14 }}>
                <span>payment <Tx hash={p.payment.txHash} base={ex} /></span>
                <span>terms <Tx hash={p.termsAnchor?.txHash} base={ex} /></span>
                {p.settlement?.evidenceAnchor && <span>evidence <Tx hash={p.settlement.evidenceAnchor.txHash} base={ex} /></span>}
              </dd>
            </dl>
            {p.status === 'ACTIVE' && <div style={{ marginTop: 12 }}><button className="btn sec sm" disabled={busy === p.id} onClick={() => check(p.id)}>{busy === p.id ? <Spinner /> : null} Check the aircraft now</button> <span className="mut" style={{ fontSize: 13 }}>Also runs automatically every 5 minutes.</span></div>}
          </div>
        );
      })}
    </div>
  );
}
