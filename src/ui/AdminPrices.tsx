// Admin -> Mobile money prices: Monime has no price ids, so the price of each pass is set here.
// The checkout reads these when someone pays, and the app shows them on the plan sheets.
import { useEffect, useState } from 'react';
import { refreshAvailable } from '../account/available';
import { listPassPrices, PASS_LABEL, PASS_ORDER, savePassPrice, type PassPlan, type PassPrice } from '../account/passPrices';
import { humanError } from './copy';

type Row = { sle: string; active: boolean; saved?: PassPrice };

export function AdminPrices() {
  const [rows, setRows] = useState<Record<PassPlan, Row> | null>(null);
  const [busy, setBusy] = useState<PassPlan | null>(null);
  const [msg, setMsg] = useState('');
  const load = () => listPassPrices().then((list) => {
    const by = Object.fromEntries(list.map((p) => [p.plan, p]));
    setRows(Object.fromEntries(PASS_ORDER.map((k) => [k, { sle: by[k] ? String(by[k].amount_minor / 100) : '', active: by[k]?.active ?? false, saved: by[k] }])) as Record<PassPlan, Row>);
  }).catch((e) => setMsg(humanError(e, 'Loading the prices')));
  useEffect(() => { void load(); }, []);

  const set = (k: PassPlan, r: Partial<Row>) => setRows((all) => all && { ...all, [k]: { ...all[k], ...r } });
  const save = (k: PassPlan) => {
    if (!rows) return;
    setBusy(k); setMsg('');
    savePassPrice(k, Number(rows[k].sle.replace(/,/g, '')), rows[k].active)
      .then(() => { setMsg(`${PASS_LABEL[k]}: ${rows[k].active ? `SLE ${Number(rows[k].sle.replace(/,/g, '')).toLocaleString('en-US')}, on sale` : 'not on sale'}.`); refreshAvailable(); return load(); })
      .catch((e) => setMsg(humanError(e, 'Saving the price')))
      .finally(() => setBusy(null));
  };

  return (
    <div className="card">
      <div className="card-head"><b>Mobile money prices</b><span className="muted small">Orange Money, Afrimoney and local cards through Monime</span></div>
      <p className="small muted">Monime has no price ids, so you set each pass's price here. A pass that isn't on sale is hidden from learners. Card prices are set in Stripe.</p>
      {msg && <p className="small">{msg}</p>}
      {rows && (
        <table className="admin-table">
          <thead><tr><th>Pass</th><th>Price (SLE)</th><th>On sale</th><th /></tr></thead>
          <tbody>{PASS_ORDER.map((k) => {
            const r = rows[k];
            const changed = !r.saved || String(r.saved.amount_minor / 100) !== r.sle.replace(/,/g, '') || r.saved.active !== r.active;
            return (
              <tr key={k}>
                <td><b>{PASS_LABEL[k]}</b>{r.saved?.updated_at && <><br /><small className="muted">Changed {new Date(r.saved.updated_at).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })}</small></>}</td>
                <td><input className="price-in" inputMode="decimal" aria-label={`${PASS_LABEL[k]} price in SLE`} value={r.sle} placeholder="200" onChange={(e) => set(k, { sle: e.target.value })} /></td>
                <td><input type="checkbox" aria-label={`${PASS_LABEL[k]} on sale`} checked={r.active} onChange={(e) => set(k, { active: e.target.checked })} /></td>
                <td className="admin-acts"><button className="btn dark sm" disabled={!changed || busy === k || !r.sle} onClick={() => save(k)}>{busy === k ? 'Saving…' : 'Save'}</button></td>
              </tr>
            );
          })}</tbody>
        </table>
      )}
    </div>
  );
}
