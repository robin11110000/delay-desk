import { useCallback, useEffect, useState } from 'react';
import { call, api, ApiError, fmt, short } from './api';
import { Spinner, Tx, Hash, mmss, useNow, useToast } from './ui';
import { proveIdentity, sendSponsored, Wallet } from './wallet';

type Props = { status: any; wallet: Wallet | null; gateToken: string | null; setGateToken: (t: string | null) => void; connect: () => void; connecting: boolean; onPurchased: (p: any) => void };
type Seq = { id: string; label: string; state: 'wait' | 'on' | 'done' | 'fail'; note?: any }[];

const decodeExp = (token: string): number => { try { return JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))).exp; } catch { return 0; } };

export default function Buy({ status, wallet, gateToken, setGateToken, connect, connecting, onPurchased }: Props) {
  const toast = useToast();
  const [flights, setFlights] = useState<any[] | null>(null);
  const [flightsErr, setFlightsErr] = useState('');
  const [flight, setFlight] = useState<string>('');
  const [typed, setTyped] = useState('');
  const [threshold, setThreshold] = useState(10);
  const [quote, setQuote] = useState<any>(null);
  const [qToken, setQToken] = useState('');
  const [quoting, setQuoting] = useState(false);
  const [err, setErr] = useState('');
  const [gating, setGating] = useState(false);
  const [gateInfo, setGateInfo] = useState<any>(null);
  const [seq, setSeq] = useState<Seq>([]);
  const [challenge, setChallenge] = useState<any>(null);
  const [paying, setPaying] = useState(false);
  const now = useNow();

  const loadFlights = useCallback(async () => {
    setFlights(null); setFlightsErr('');
    try { setFlights((await call('/api/flights')).flights); } catch (e: any) { setFlightsErr(e.message); setFlights([]); }
  }, []);
  useEffect(() => { loadFlights(); }, [loadFlights]);

  const needGate = status?.gateRequired && !gateToken;
  const gateDone = !status?.gateRequired || !!gateToken;

  async function runGate() {
    if (!wallet) return;
    setGating(true); setErr('');
    try {
      const r = await call('/api/verify/request', { body: { account: wallet.account } });
      setGateInfo({ requestTx: r.anchorTx, explorerUrl: r.explorerUrl });
      const vp = await proveIdentity(wallet, r.request);
      const v = await call('/api/verify/presentation', { body: { account: wallet.account, request: r.request, presentation: vp } });
      setGateToken(v.gateToken); setGateInfo({ requestTx: r.anchorTx, requestUrl: r.explorerUrl, auditTx: v.auditAnchorTx, auditUrl: v.explorerUrl });
      toast('Identity proven with zero-knowledge. Nothing about you was revealed.');
    } catch (e: any) { setErr(e?.data?.error || e.message || 'Verification failed'); }
    setGating(false);
  }

  async function getQuote(f = flight) {
    if (!wallet || !f) return;
    setQuoting(true); setErr(''); setQuote(null); setSeq([]); setChallenge(null);
    try {
      const r = await call('/api/quote', { body: { flight: f, thresholdMin: threshold, account: wallet.account, gateToken } });
      setQuote(r.quote); setQToken(r.token);
    } catch (e: any) {
      if (e?.data?.code === 'zk_gate_required') setGateToken(null);
      setErr(e?.data?.error || e.message);
    }
    setQuoting(false);
  }

  const upd = (id: string, state: Seq[number]['state'], note?: any) => setSeq((s) => s.map((x) => (x.id === id ? { ...x, state, note: note ?? x.note } : x)));

  async function pay() {
    if (!wallet || !quote) return;
    setPaying(true); setErr('');
    setSeq([
      { id: 'x402', label: 'Ask the underwriter for a price (HTTP 402 challenge)', state: 'on' },
      { id: 'build', label: 'Desk builds the payment and signs it as fee sponsor', state: 'wait' },
      { id: 'sign', label: 'You review and sign the payment in your wallet', state: 'wait' },
      { id: 'chain', label: 'Payment confirmed on Concordium', state: 'wait' },
      { id: 'policy', label: 'Policy issued, terms hash anchored on chain', state: 'wait' },
    ]);
    try {
      const ch = await api('/api/policy', { body: { token: qToken } });
      if (ch.status !== 402) throw new Error('Expected an HTTP 402 payment challenge');
      setChallenge(ch.data); upd('x402', 'done'); upd('build', 'on');
      const sp = await call('/api/sponsor', { body: { token: qToken } });
      upd('build', 'done'); upd('sign', 'on');
      const txHash = await sendSponsored(wallet, sp.sponsoredTransaction);
      upd('sign', 'done', txHash); upd('chain', 'on');
      const header = btoa(JSON.stringify({ txHash }));
      let policy: any = null;
      for (let i = 0; i < 40 && !policy; i++) {
        const r = await api('/api/policy', { body: { token: qToken }, headers: { 'x-payment': header } });
        if (r.status === 201) policy = r.data;
        else if (r.status === 202 || (r.status === 402 && r.data?.pending)) await new Promise((res) => setTimeout(res, 3000));
        else throw new Error(r.data?.error || `Payment rejected (${r.status})`);
        if (i === 0 && !policy) upd('chain', 'on', txHash);
      }
      if (!policy) throw new Error('The payment was submitted but has not been confirmed yet. Check My policies in a minute.');
      upd('chain', 'done', txHash); upd('policy', 'done', policy.termsAnchor?.txHash);
      toast('Cover active. The oracle is now watching the flight.');
      setQuote(null); onPurchased(policy);
    } catch (e: any) {
      const cur = (s: Seq) => s.find((x) => x.state === 'on')?.id;
      setSeq((s) => s.map((x) => (x.id === cur(s) ? { ...x, state: 'fail' } : x)));
      setErr(e?.data?.error || e.message || 'Payment failed');
    }
    setPaying(false);
  }

  const exp = qToken ? decodeExp(qToken) : 0;
  const left = exp - now;
  const expired = quote && left <= 0;

  return (
    <div className="grid">
      <section className="hero">
        <h1>Flight-delay cover from <em>verified AI agents</em>.</h1>
        <p>Pick a flight in the air right now. A forecaster agent prices the risk, an oracle agent watches the aircraft on two independent ADS-B networks, and an underwriter agent pays you automatically if it lands late. Everything settles from your own Concordium wallet.</p>
      </section>

      {status && !status.ready && (
        <div className="alert warn"><b>This deployment is not fully configured yet.</b> {status.checks?.filter((c: any) => !c.ok && ['desk', 'funds', 'session', 'store'].includes(c.id)).map((c: any) => c.label + ' (' + c.detail + ')').join('; ')}. See the Judge guide tab.</div>
      )}

      <div className={`card step ${wallet ? 'done' : 'now'}`}>
        <div className="hd"><span className="n">{wallet ? '✓' : '1'}</span><h2>Connect your Concordium wallet</h2></div>
        {wallet ? (
          <p className="sub" style={{ margin: 0 }}>Connected as <span className="mono">{short(wallet.account, 8, 8)}</span> on {status?.network}. You will sign one payment; the desk pays the network fee.</p>
        ) : (
          <>
            <p className="sub">Delay Desk needs the <a href="https://chromewebstore.google.com/search/concordium%20wallet" target="_blank" rel="noreferrer">Concordium Wallet for Web</a> browser extension, switched to <b>Testnet</b>, with a testnet account that holds a little CCD (the wallet's Activity tab has a one-time faucet).</p>
            <button className="btn lg" onClick={connect} disabled={connecting}>{connecting ? <Spinner /> : null} Connect wallet</button>
          </>
        )}
      </div>

      <div className={`card step ${!wallet ? 'lock' : gateDone ? 'done' : 'now'}`}>
        <div className="hd"><span className="n">{wallet && gateDone ? '✓' : '2'}</span><h2>Prove who you are, without telling us</h2></div>
        {!status?.gateRequired ? <p className="sub" style={{ margin: 0 }}>The identity gate is switched off on this deployment.</p> : gateToken ? (
          <p className="sub" style={{ margin: 0 }}>Verified: you are at least {status.minAge}{status.requireEU ? ' and an EU resident' : ''}. We only learned that yes/no answer. {gateInfo?.auditTx && <>Audit record on chain: <Tx hash={gateInfo.auditTx} base={status.explorer} /></>}</p>
        ) : (
          <>
            <p className="sub">Concordium's zero-knowledge proof lets your wallet show your identity provider's signed claim that you are {status?.minAge}+{status?.requireEU ? ' and live in the EU' : ''}, without revealing your birth date or anything else. The request and the result are both anchored on chain.</p>
            <button className="btn" disabled={!wallet || gating} onClick={runGate}>{gating ? <Spinner /> : null} Prove {status?.minAge}+ with zero knowledge</button>
            {gateInfo?.requestTx && gating && <p className="sub" style={{ marginTop: 10 }}>Request anchored: <Tx hash={gateInfo.requestTx} base={status.explorer} />. Approve it in your wallet…</p>}
          </>
        )}
      </div>

      <div className={`card step ${!wallet || needGate ? 'lock' : quote ? 'done' : 'now'}`}>
        <div className="hd"><span className="n">{quote ? '✓' : '3'}</span><h2>Choose a flight that is in the air</h2><span className="sp" /><button className="btn ghost sm" onClick={loadFlights}>↻ Refresh</button></div>
        <p className="sub">Live from two ADS-B networks. Sorted by how soon they land, so you can watch your cover resolve. Cover pays if the aircraft touches down later than the time predicted when you buy.</p>
        {flights === null ? <div className="flights">{[0, 1, 2, 3].map((i) => <div key={i} className="skel" />)}</div> : (
          <div className="flights" role="listbox" aria-label="Live flights">
            {flights.map((f) => (
              <button key={f.callsign} role="option" aria-selected={flight === f.flight} className={`fl ${flight === f.flight ? 'sel' : ''}`} onClick={() => { setFlight(f.flight); setQuote(null); }} disabled={!wallet || needGate}>
                <b>{f.flight}</b> <span className="mut">· {f.airline}</span>
                <div className="r">{f.origin} <span className="arrow">→</span> {f.destination}</div>
                <div className="m">lands in ~{f.etaMinutes} min · {fmt(f.distanceKm, 0)} km out</div>
              </button>
            ))}
            {!flights.length && <p className="mut">{flightsErr || 'No suitable flights right now, try refresh or type a flight number.'}</p>}
          </div>
        )}
        <div className="row" style={{ marginTop: 14 }}>
          <input className="in" placeholder="or type a flight, e.g. UA1234" value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Flight number" disabled={!wallet || needGate} />
          <button className="btn sec sm" disabled={!typed || !wallet || needGate} onClick={() => { setFlight(typed.toUpperCase().replace(/\s/g, '')); setQuote(null); }}>Use</button>
        </div>
        <p className="sub" style={{ margin: '16px 0 8px' }}>Pay out if it lands at least this many minutes later than predicted:</p>
        <div className="chips" role="radiogroup">
          {(status?.thresholds ?? [5, 10, 20, 30]).map((t: number) => <button key={t} role="radio" aria-checked={threshold === t} className={`chip ${threshold === t ? 'on' : ''}`} onClick={() => { setThreshold(t); setQuote(null); }}>{t} min</button>)}
        </div>
        <div style={{ marginTop: 16 }}><button className="btn lg" disabled={!wallet || needGate || !flight || quoting} onClick={() => getQuote()}>{quoting ? <Spinner /> : null} {flight ? `Get a quote for ${flight}` : 'Select a flight'}</button></div>
        {err && <div className="alert bad" role="alert">{err}</div>}
      </div>

      {quote && (
        <div className="card step now">
          <div className="hd"><span className="n">4</span><h2>Your quote</h2><span className="sp" /><span className={`pill ${expired ? 'bad' : 'acc'}`}>{expired ? 'expired, refresh' : `valid ${mmss(left)}`}</span></div>
          <div className="row sb" style={{ margin: '8px 0 16px', alignItems: 'flex-end' }}>
            <div><div className="mut">Premium</div><div className="big">{fmt(quote.premium)} {quote.asset}</div></div>
            <div><div className="mut">If it lands {quote.terms.thresholdMin}+ min late you receive</div><div className="big ok">{fmt(quote.payout)} {quote.asset}</div></div>
          </div>
          <dl className="kv">
            <dt>Flight</dt><dd><b>{quote.flight.flight}</b> {quote.route.origin.city} ({quote.route.origin.iata}) → {quote.route.destination.city} ({quote.route.destination.iata})</dd>
            <dt>Predicted arrival</dt><dd>{new Date(quote.terms.baselineArrivalMs).toLocaleTimeString()} <span className="mut">(lands in ~{quote.snapshot.etaMinutes} min, {fmt(quote.snapshot.distanceToDestKm, 0)} km out, source {quote.snapshot.source})</span></dd>
            <dt>FAA conditions</dt><dd>origin delay {quote.snapshot.faa.origin ?? 0} min · destination delay {quote.snapshot.faa.destination === 'closed' ? 'closed' : (quote.snapshot.faa.destination ?? 0) + ' min'}</dd>
            <dt>Forecaster agent</dt><dd>{quote.forecast.forecasterId}: <b>{fmt(quote.forecast.probability * 100, 1)}%</b> chance of slipping that much <span className="mut">(baseline model says {fmt(quote.comparison.probability * 100, 1)}%)</span></dd>
            <dt>Terms hash</dt><dd><Hash v={quote.termsHash} /> <span className="mut">anchored after you pay</span></dd>
            <dt>Resolution</dt><dd className="mut">Two independent sources must agree within {quote.terms.resolution.toleranceMin} min or the case goes to review; no result after {quote.terms.resolution.noDataRefundAfterHours} h refunds you.</dd>
          </dl>
          <div style={{ marginTop: 18 }}><button className="btn lg" disabled={paying || expired} onClick={pay}>{paying ? <Spinner /> : null} Pay {fmt(quote.premium)} {quote.asset} from my wallet</button></div>
          <p className="sub" style={{ marginTop: 10 }}>Wallet fee is sponsored by the desk. Cover is a fixed-payout parametric contract, not a wager: the payout depends on an objective, independently measured event.</p>
          {seq.length > 0 && <ul className="seq" aria-live="polite">{seq.map((s) => <li key={s.id} className={s.state === 'on' ? 'on' : s.state === 'done' ? 'done' : s.state === 'fail' ? 'fail' : ''}><span className="ico">{s.state === 'done' ? '✓' : s.state === 'fail' ? '!' : ''}</span><span>{s.label}</span>{s.id === 'sign' && s.note && <Tx hash={s.note} base={status.explorer} />}{s.id === 'policy' && s.note && <Tx hash={s.note} base={status.explorer} />}</li>)}</ul>}
          {challenge && <details><summary>See the x402 challenge the underwriter sent</summary><pre className="code">{JSON.stringify(challenge, null, 2)}</pre></details>}
        </div>
      )}
    </div>
  );
}
