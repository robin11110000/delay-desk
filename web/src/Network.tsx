import { useEffect, useState } from 'react';
import { call, short, fmt } from './api';
import { Acct, Hash, Tx } from './ui';

export default function Network({ status }: { status: any }) {
  const [ledger, setLedger] = useState<any>(null);
  const [agents, setAgents] = useState<any>(null);
  const [badge, setBadge] = useState('');
  const [badgeRes, setBadgeRes] = useState<any>(null);
  useEffect(() => { call('/api/ledger').then(setLedger).catch(() => setLedger({ entries: [], anchors: [], leaderboard: [], verify: {} })); call('/api/agents').then(setAgents).catch(() => setAgents({})); }, []);
  const ex = status?.explorer ?? '';
  const owned = agents?.owned?.agents ?? [];

  return (
    <div className="grid">
      <div className="card">
        <h2>Accountable agents</h2>
        <p className="sub">Three agents run the desk. Each is an NFT in the Concordium Agent Registry owned by the desk account, whose identity traces to a verified owner. Anyone can check them against the chain.</p>
        {agents?.desk ? <p>Owner account: <Acct addr={agents.desk} base={ex} /></p> : <p className="mut">No desk account configured.</p>}
        {agents?.owned?.error && <div className="alert warn">Registry lookup failed: {agents.owned.error}</div>}
        {agents?.desk && !owned.length && !agents?.owned?.error && <div className="alert info">No agents are registered for this account yet. Run <code>npm run register-agents</code> (see the README).</div>}
        {owned.length > 0 && <table><thead><tr><th>Agent token</th><th>Status</th><th>Card hash matches chain</th><th>Badge</th></tr></thead><tbody>
          {owned.map((a: any) => <tr key={a.token_address}><td className="mono">{short(a.token_address, 8, 6)}{a.agent_uri && <div className="dim" style={{ fontSize: 12 }}><a href={a.agent_uri} target="_blank" rel="noreferrer">agent card ↗</a></div>}</td><td>{a.on_chain?.status}</td><td>{a.checks?.hash_matches_on_chain ? <span className="ok">✓ yes</span> : <span className="warn">no</span>}</td><td>{a.badge_valid ? <span className="pill ok">Verified by Concordium</span> : <span className="pill warn">incomplete</span>}</td></tr>)}
        </tbody></table>}
        <div className="row" style={{ marginTop: 14 }}>
          <input className="in" style={{ flex: 1, minWidth: 220 }} placeholder="Check any badge or account in the registry" value={badge} onChange={(e) => setBadge(e.target.value)} aria-label="Badge or account" />
          <button className="btn sec sm" disabled={!badge} onClick={async () => setBadgeRes(await call(`/api/check-badge?id=${encodeURIComponent(badge)}`).catch((e) => ({ error: e.message })))}>Verify</button>
        </div>
        {badgeRes && <pre className="code" style={{ marginTop: 10 }}>{JSON.stringify(badgeRes, null, 2)}</pre>}
      </div>

      <div className="card">
        <h2>Forecaster records</h2>
        <p className="sub">Probabilities are scored with the Brier score (lower is better) once outcomes are known, and rolled up per owner so dropping a badly scoring agent cannot reset a record.</p>
        {!ledger ? <p className="mut">Loading…</p> : ledger.leaderboard.length === 0 ? <p className="mut">No settled forecasts yet. They appear as policies resolve.</p> :
          <table><thead><tr><th>Owner</th><th>Agents</th><th>Predictions</th><th>Settled</th><th>Mean Brier</th></tr></thead><tbody>{ledger.leaderboard.map((x: any) => <tr key={x.ownerRef}><td><Acct addr={x.ownerRef} base={ex} /></td><td>{x.agents.join(', ')}</td><td>{x.predictions}</td><td>{x.settled}</td><td>{x.meanBrier ?? '—'}</td></tr>)}</tbody></table>}
      </div>

      <div className="card">
        <h2>On-chain anchors</h2>
        <p className="sub">Policy terms, evidence bundles and identity checks are hashed and written to Concordium with <code>register_data</code>. Re-hash the data and compare to prove nothing was changed afterwards.</p>
        {!ledger?.anchors?.length ? <p className="mut">None yet.</p> : <table><thead><tr><th>Kind</th><th>Reference</th><th>Hash</th><th>Transaction</th></tr></thead><tbody>{ledger.anchors.map((a: any, i: number) => <tr key={i}><td>{a.kind}</td><td className="mono">{short(a.ref, 8, 4)}</td><td><Hash v={a.hash} /></td><td><Tx hash={a.txHash} base={ex} /></td></tr>)}</tbody></table>}
      </div>

      <div className="card">
        <h2>Audit trail <span className={`pill ${ledger?.verify?.ok ? 'ok' : 'bad'}`} style={{ marginLeft: 8 }}>{ledger?.verify?.ok ? 'hash chain intact' : 'chain broken'}</span></h2>
        <p className="sub">Every automated decision that moved money is logged in a hash chain, in the spirit of EU AI Act Article 12 record keeping.</p>
        {!ledger?.entries?.length ? <p className="mut">No entries yet.</p> : <table><thead><tr><th>#</th><th>When</th><th>Actor</th><th>Action</th><th>Hash</th></tr></thead><tbody>{ledger.entries.slice(0, 25).map((e: any) => <tr key={e.seq}><td>{e.seq}</td><td className="mut">{new Date(e.ts).toLocaleTimeString()}</td><td>{e.actor}</td><td>{e.action}</td><td><Hash v={e.hash} n={6} /></td></tr>)}</tbody></table>}
      </div>
    </div>
  );
}
