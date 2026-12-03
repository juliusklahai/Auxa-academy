// Admin → Marketplace: upload MusicXML, price it, publish it, give it away, and see sales.
import { useEffect, useState } from 'react';
import { createItem, giftItem, readUpload, sales, updateItem, type ItemFields, type Sale, type Upload } from '../market/admin';
import { listItems, sle, usd, type MarketItem } from '../market/store';
import { humanError } from './copy';
import { Icon } from './Icon';
import { Select } from './Select';

const BLANK: ItemFields = {
  title: '', composer: '', arranger: '', level: 'Intermediate', instrument: 'Piano', description: '',
  rights: '', preview_bars: 8, price_usd_cents: 400, price_sle_minor: 9000, published: true,
};

export function AdminMarket() {
  const [items, setItems] = useState<MarketItem[]>([]);
  const [sold, setSold] = useState<Sale[]>([]);
  const [editing, setEditing] = useState<MarketItem | 'new' | null>(null);
  const [msg, setMsg] = useState('');
  const [gift, setGift] = useState({ email: '', item: '' });
  const reload = () => { listItems(true).then(setItems).catch((e) => setMsg(humanError(e, 'Loading the marketplace'))); sales().then(setSold).catch(() => undefined); };
  useEffect(reload, []);

  const totals = sold.reduce<Record<string, number>>((t, s) => { if (s.amount_minor && s.currency) t[s.currency.toUpperCase()] = (t[s.currency.toUpperCase()] ?? 0) + s.amount_minor; return t; }, {});
  const money = (cur: string, minor: number) => (cur === 'SLE' ? sle(minor) : cur === 'USD' ? usd(minor) : `${cur} ${(minor / 100).toFixed(2)}`);

  return (
    <div className="card admin-market">
      <div className="card-head"><b>Marketplace</b><span className="muted small">{items.length} pieces · {sold.length} sold</span></div>
      {msg && <p className="small">{msg}</p>}
      {editing
        ? <ItemForm item={editing === 'new' ? null : editing} onDone={(m) => { setEditing(null); if (m) setMsg(m); reload(); }} />
        : <button className="btn dark" onClick={() => { setMsg(''); setEditing('new'); }}><Icon name="upload" size={15} /> Upload a piece</button>}

      {items.length > 0 && (
        <table className="admin-table">
          <thead><tr><th>Piece</th><th>Price</th><th>Preview</th><th>Status</th><th /></tr></thead>
          <tbody>{items.map((it) => (
            <tr key={it.id}>
              <td><b>{it.title}</b><br /><small className="muted">{it.composer} · {it.level} · {it.bars} bars</small></td>
              <td>{usd(it.price_usd_cents)}<br /><small className="muted">{sle(it.price_sle_minor)}</small></td>
              <td>{it.preview_bars} bars</td>
              <td>{it.published ? 'For sale' : 'Hidden'}</td>
              <td className="admin-acts">
                <button className="btn ghost sm" onClick={() => { setMsg(''); setEditing(it); }}>Edit</button>
                <button className="btn ghost sm" onClick={() => updateItem(it, { published: !it.published }).then(() => { setMsg(it.published ? `${it.title} is hidden. Buyers keep it.` : `${it.title} is for sale.`); reload(); }).catch((e) => setMsg(humanError(e, 'Saving')))}>{it.published ? 'Hide' : 'Sell'}</button>
              </td>
            </tr>
          ))}</tbody>
        </table>
      )}

      {items.length > 0 && (
        <form className="acct-row" onSubmit={(e) => { e.preventDefault(); giftItem(gift.email, gift.item).then(() => { setMsg(`Given to ${gift.email.trim()}.`); setGift({ email: '', item: gift.item }); reload(); }).catch((er) => setMsg(humanError(er, 'Giving the piece'))); }}>
          <input type="email" required placeholder="Give a piece to (email)" value={gift.email} onChange={(e) => setGift({ ...gift, email: e.target.value })} />
          <Select value={gift.item} aria-label="Piece to give" onChange={(e) => setGift({ ...gift, item: e.target.value })}>
            <option value="">Choose a piece</option>{items.map((it) => <option key={it.id} value={it.id}>{it.title}</option>)}
          </Select>
          <button className="btn dark" disabled={!gift.item}>Give</button>
        </form>
      )}

      <div className="card-head" style={{ marginTop: 'var(--s-16)' }}><b>Sales</b><span className="muted small">{Object.entries(totals).map(([c, m]) => money(c, m)).join(' · ') || 'None yet'}</span></div>
      {sold.length === 0 ? <p className="muted small">No sales yet. They show up here the moment someone pays.</p> : (
        <table className="admin-table">
          <thead><tr><th>When</th><th>Piece</th><th>Buyer</th><th>Paid</th></tr></thead>
          <tbody>{sold.map((s) => (
            <tr key={s.id}>
              <td>{new Date(s.created_at).toLocaleDateString()}</td>
              <td>{s.title}</td>
              <td>{s.email ?? '-'}</td>
              <td>{s.provider === 'gift' ? 'Gift' : s.amount_minor && s.currency ? `${money(s.currency.toUpperCase(), s.amount_minor)} (${s.provider === 'stripe' ? 'card' : 'mobile money'})` : s.provider}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}

function ItemForm({ item, onDone }: { item: MarketItem | null; onDone: (msg?: string) => void }) {
  const [f, setF] = useState<ItemFields>(() => (item ? Object.fromEntries(Object.keys(BLANK).map((k) => [k, item[k as keyof ItemFields]])) as unknown as ItemFields : BLANK));
  const [up, setUp] = useState<Upload | null>(null);
  const [cover, setCover] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = <K extends keyof ItemFields>(k: K, v: ItemFields[K]) => setF((x) => ({ ...x, [k]: v }));

  const pick = async (file: File) => {
    setErr('');
    try {
      const u = await readUpload(file);
      setUp(u);
      setF((x) => ({ ...x, title: x.title || u.title, composer: x.composer || u.composer, preview_bars: Math.min(x.preview_bars, Math.max(1, Math.floor(u.bars / 3))) }));
    } catch (e) { setErr(humanError(e, 'Reading that file')); }
  };
  const save = async () => {
    if (!item && !up) { setErr('Choose a MusicXML file first.'); return; }
    if (!f.title.trim()) { setErr('Give the piece a title.'); return; }
    if (!f.rights.trim()) { setErr('Say why you can sell it, for example "Arrangement by Auxa" or "Public domain".'); return; }
    setBusy(true); setErr('');
    try {
      if (item) await updateItem(item, f, cover); else await createItem(f, up!, cover);
      onDone(item ? `${f.title} is saved.` : `${f.title} is ${f.published ? 'for sale' : 'saved, hidden'}.`);
    } catch (e) { setErr(humanError(e, 'Saving the piece')); }
    setBusy(false);
  };

  return (
    <div className="market-form">
      {!item && (
        <label className="market-file">
          <span>{up ? `${up.title}: ${up.bars} bars` : 'MusicXML file (.musicxml, .xml or .mxl)'}</span>
          <input type="file" accept=".musicxml,.xml,.mxl" onChange={(e) => { const x = e.target.files?.[0]; if (x) void pick(x); }} />
        </label>
      )}
      <div className="market-fields">
        <label>Title<input value={f.title} maxLength={160} onChange={(e) => set('title', e.target.value)} /></label>
        <label>Composer<input value={f.composer} onChange={(e) => set('composer', e.target.value)} /></label>
        <label>Arranger<input value={f.arranger} onChange={(e) => set('arranger', e.target.value)} /></label>
        <label>Instrument<input value={f.instrument} onChange={(e) => set('instrument', e.target.value)} /></label>
        <label>Level<Select value={f.level} onChange={(e) => set('level', e.target.value as ItemFields['level'])}><option>Beginner</option><option>Intermediate</option><option>Advanced</option></Select></label>
        <label>Free preview (bars)<input type="number" min={0} max={64} value={f.preview_bars} onChange={(e) => set('preview_bars', Math.max(0, Math.min(64, Math.round(+e.target.value || 0))))} /></label>
        <label>Price by card (USD)<input type="number" min={0.5} step={0.01} value={f.price_usd_cents / 100} onChange={(e) => set('price_usd_cents', Math.round((+e.target.value || 0) * 100))} /></label>
        <label>Price by mobile money (SLE)<input type="number" min={1} step={1} value={f.price_sle_minor / 100} onChange={(e) => set('price_sle_minor', Math.round((+e.target.value || 0) * 100))} /></label>
      </div>
      <label className="market-wide">About this piece<textarea rows={2} maxLength={1000} value={f.description} onChange={(e) => set('description', e.target.value)} placeholder="One or two lines buyers will see." /></label>
      <label className="market-wide">Why you can sell it<input value={f.rights} maxLength={300} onChange={(e) => set('rights', e.target.value)} placeholder='For example "Arrangement by Auxa" or "Public domain"' /></label>
      <label className="market-file"><span>{cover ? cover.name : item?.cover_path ? 'Change the cover image (optional)' : 'Cover image (optional)'}</span><input type="file" accept="image/*" onChange={(e) => setCover(e.target.files?.[0] ?? null)} /></label>
      <label className="check"><input type="checkbox" checked={f.published} onChange={(e) => set('published', e.target.checked)} /> For sale now</label>
      {err && <p className="small tip">{err}</p>}
      <div className="row">
        <button className="btn lime" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : item ? 'Save changes' : 'Upload and save'}</button>
        <button className="btn" disabled={busy} onClick={() => onDone()}>Cancel</button>
      </div>
    </div>
  );
}
