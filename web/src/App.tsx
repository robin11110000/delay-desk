import { useCallback, useEffect, useState } from 'react';
import { call, short } from './api';
import { connectWallet, onWalletEvents, Wallet, isTestnetChain } from './wallet';
import { Toasts, useToast } from './ui';
import Buy from './Buy';
import Policies from './Policies';
import Network from './Network';
import Guide from './Guide';

type Tab = 'buy' | 'policies' | 'network' | 'guide';
const TABS: [Tab, string][] = [['buy', 'Buy cover'], ['policies', 'My policies'], ['network', 'Agents & audit'], ['guide', 'Judge guide']];

function Shell() {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>((location.hash.slice(1) as Tab) || 'buy');
  const [status, setStatus] = useState<any>(null);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [noWallet, setNoWallet] = useState(false);
  const [gateToken, setGateTokenState] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string>();

  useEffect(() => { call('/api/status').then(setStatus).catch(() => setStatus({ ready: false, checks: [], network: 'testnet' })); }, []);
  useEffect(() => { const f = () => setTab((location.hash.slice(1) as Tab) || 'buy'); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const go = (t: Tab) => { location.hash = t; setTab(t); window.scrollTo({ top: 0 }); };

  const setGateToken = (t: string | null) => { setGateTokenState(t); if (wallet) { t ? sessionStorage.setItem(`gate:${wallet.account}`, t) : sessionStorage.removeItem(`gate:${wallet.account}`); } };
  useEffect(() => { if (wallet) setGateTokenState(sessionStorage.getItem(`gate:${wallet.account}`)); else setGateTokenState(null); }, [wallet?.account]);

  const connect = useCallback(async () => {
    setConnecting(true); setNoWallet(false);
    try {
      const w = await connectWallet();
      setWallet(w);
      onWalletEvents(w.provider, {
        account: (a) => a && setWallet((cur) => (cur ? { ...cur, account: a } : cur)),
        chain: (c) => setWallet((cur) => (cur ? { ...cur, chain: c } : cur)),
        disconnect: () => setWallet(null),
      });
      toast('Wallet connected');
    } catch (e: any) { if (e.message === 'NO_WALLET') setNoWallet(true); else toast(e.message, true); }
    setConnecting(false);
  }, [toast]);

  const wrongChain = wallet && status && !isTestnetChain(wallet.chain, status.genesisHash);

  return (
    <>
      <header className="top"><div className="wrap">
        <a className="logo" href="#buy" onClick={() => go('buy')} style={{ textDecoration: 'none' }}><i><svg width="16" height="16" viewBox="0 0 32 32"><path d="M5 19l22-10-7 17-4-7z" fill="#04111f" /></svg></i>Delay Desk</a>
        <nav className="tabs" aria-label="Sections">{TABS.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => go(k)} aria-current={tab === k}>{l}</button>)}</nav>
        <span className="sp" />
        <span className="pill hide-sm" title="Deployment readiness"><span className={`dot ${status?.ready ? 'ok' : 'bad'}`} />{status?.network ?? '…'}</span>
        {wallet ? <span className="pill ok mono" title={wallet.account}>{short(wallet.account, 6, 5)}</span> : <button className="btn sm" onClick={connect} disabled={connecting}>Connect wallet</button>}
      </div></header>
      <main><div className="wrap">
        {noWallet && <div className="alert warn">No Concordium wallet found in this browser. Install <a href="https://chromewebstore.google.com/search/concordium%20wallet" target="_blank" rel="noreferrer">Concordium Wallet for Web</a>, set it to Testnet, reload, then connect.</div>}
        {wrongChain && <div className="alert bad">Your wallet is not on Testnet. Switch the network in the wallet, then reconnect.</div>}
        {tab === 'buy' && <Buy status={status} wallet={wallet} gateToken={gateToken} setGateToken={setGateToken} connect={connect} connecting={connecting} onPurchased={(p) => { setHighlight(p.id); go('policies'); }} />}
        {tab === 'policies' && <Policies status={status} account={wallet?.account ?? null} highlight={highlight} />}
        {tab === 'network' && <Network status={status} />}
        {tab === 'guide' && <Guide status={status} />}
      </div></main>
      <footer><div className="wrap">Delay Desk · parametric cover, not a wager · built for the Concordium Trusted Agents Hackathon · testnet only · <a href="https://github.com/robin11110000/delay-desk" target="_blank" rel="noreferrer">source</a></div></footer>
    </>
  );
}

export default function App() { return <Toasts><Shell /></Toasts>; }
