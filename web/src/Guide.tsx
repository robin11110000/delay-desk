import { useState } from 'react';
import { short } from './api';
import { sdkSelfTest } from './wallet';
import { Spinner } from './ui';
import { Acct } from './ui';

export default function Guide({ status }: { status: any }) {
  const ex = status?.explorer ?? '';
  const [tests, setTests] = useState<any[] | null>(null);
  const [running, setRunning] = useState(false);
  return (
    <div className="grid guide">
      <div className="card">
        <h2>Try it in five minutes</h2>
        <p className="sub">You need a Chromium browser, the Concordium Wallet for Web extension on <b>Testnet</b>, and a testnet account with some CCD.</p>
        <ol>
          <li><b>Wallet.</b> Install <a href="https://chromewebstore.google.com/search/concordium%20wallet" target="_blank" rel="noreferrer">Concordium Wallet for Web</a>, create or import a wallet, choose <b>Testnet</b>, and create an account (this uses a testnet identity).</li>
          <li><b>Test CCD.</b> In the wallet open <i>Accounts → your account → Activity → Request CCD</i> for a one-time 20,000 testnet CCD. Our fee is sponsored, so you only need to cover the {status?.payout ?? 20} {status?.asset ?? 'CCD'} premium range.</li>
          <li><b>Connect</b> on the first tab. Switch the wallet to the account you want to use.</li>
          <li><b>Prove 18+</b> with the zero-knowledge check. Your wallet shows exactly what is requested; nothing but “yes” leaves it. The request and result are anchored on chain.</li>
          <li><b>Pick a flight</b> from the live list (choose one landing in 12–40 minutes to see the full loop) and a threshold. The quote shows what the forecaster agents think.</li>
          <li><b>Pay.</b> You see the HTTP 402 challenge, then your wallet asks you to sign a sponsored transfer. We verify it on chain, issue the policy and anchor its terms hash.</li>
          <li><b>Watch it resolve.</b> Open <i>My policies</i>. The oracle samples the aircraft on two networks every five minutes (or press “Check now”). If it lands late you are paid automatically, on chain; if the sources disagree, it is flagged for review; if there is no data, you are refunded.</li>
          <li><b>Verify everything.</b> Every payment, anchor and payout links to CCDScan. Open <i>Agents &amp; audit</i> to check the agents in the registry and the hash-chained audit log.</li>
        </ol>
      </div>
      <div className="card">
        <h2>What is real here</h2>
        <ul>
          <li>Your wallet signs and sends a real testnet payment; the desk verifies it from the chain (sender, payee, amount, memo bound to the quote).</li>
          <li>The ZK identity proof is produced by your wallet and verified by the desk with the Concordium SDK; request and audit record are anchored on chain.</li>
          <li>Flight positions come from live ADS-B (adsb.lol and OpenSky) and the FAA status feed. Payouts and refunds are real testnet transfers from the desk account.</li>
          <li>The forecasting models are intentionally simple heuristics; the accountability pipeline around them is the product.</li>
        </ul>
      </div>
      <div className="card">
        <h2>Deployment health</h2>
        <dl className="kv"><dt>Network</dt><dd>{status?.network} <span className="mut">· asset {status?.asset} · payout {status?.payout}</span></dd>
        <dt>Desk account</dt><dd><Acct addr={status?.desk} base={ex} /></dd></dl>
        <div className="row" style={{ margin: '4px 0 12px' }}><button className="btn sec sm" disabled={running} onClick={async () => { setRunning(true); setTests(await sdkSelfTest()); setRunning(false); }}>{running ? <Spinner /> : null} Run browser self-test</button><span className="mut" style={{ fontSize: 13 }}>Checks this browser can build and parse the exact payment and identity objects, and finds your wallet.</span></div>
        {tests && <table><tbody>{tests.map((t) => <tr key={t.name}><td style={{ width: 28 }}>{t.ok ? <span className="ok">✓</span> : <span className="bad">✗</span>}</td><td>{t.name}</td><td className="mut">{t.detail}</td></tr>)}</tbody></table>}
        <table><tbody>{status?.checks?.map((c: any) => <tr key={c.id}><td style={{ width: 28 }}>{c.ok ? <span className="ok">✓</span> : <span className="bad">✗</span>}</td><td>{c.label}</td><td className="mut">{typeof c.detail === 'string' ? short(c.detail, 30, 12) : ''}</td></tr>)}</tbody></table>
      </div>
    </div>
  );
}
