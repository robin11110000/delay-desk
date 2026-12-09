// Anchors the current audit-log head hash on Concordium (register_data). Needs ANCHOR_WALLET_FILE.
import { Store } from '../src/store.mjs';
import { AuditLog } from '../src/audit.mjs';
import { anchorWithWallet } from '../src/chain/anchor.mjs';
const log = new AuditLog(new Store());
const v = log.verify();
if (!v.ok) { console.error('audit chain broken at', v.brokenAt); process.exit(1); }
if (!v.head) { console.error('audit log is empty'); process.exit(1); }
const r = await anchorWithWallet(v.head);
log.append({ actor: 'oracle', action: 'audit_head_anchored', detail: { head: v.head, txHash: r.txHash } });
console.log('anchored', v.head, '\n', r.explorerUrl);
