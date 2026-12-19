// The marketplace: sheet music you buy once and keep (card or mobile money), not part of Pro or Plus.
// Anyone can hear the first bars; buyers get the whole piece to play, practice and listen to, plus a PDF.
import { useEffect, useMemo, useState } from 'react';
import { getAccount, openAccount, useAccount } from '../account/store';
import { storeBilling } from '../native/bridge';
import { buy, listItems, publicUrl, refreshOwned, sle, usd, useOwned, type MarketItem } from '../market/store';
import { humanError } from './copy';
import { Icon } from './Icon';
import { Select } from './Select';
import { SheetThumb } from './SheetThumb';

const LEVELS = ['Beginner', 'Intermediate', 'Advanced'] as const;

export function Market({ onPreview, onOpen, onPdf, onClose, notice, buyFirst }: {
  onPreview: (it: MarketItem) => void; onOpen: (it: MarketItem) => void; onPdf: (it: MarketItem) => void;
  onClose: () => void; notice?: string; /** open the payment choice for this piece right away */ buyFirst?: string;
}) {
  const acct = useAccount();
  const owned = useOwned();
  const [items, setItems] = useState<MarketItem[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [lvl, setLvl] = useState<string>('All');
  const [inst, setInst] = useState<string>('All');
  const [paying, setPaying] = useState<MarketItem | null>(null);
  const [busy, setBusy] = useState('');

  useEffect(() => { listItems().then((l) => { setItems(l); const b = l.find((i) => i.id === buyFirst); if (b && !owned.has(b.id)) askBuy(b); }).catch((e) => { setItems([]); setErr(humanError(e, 'Loading the marketplace')); }); }, []); // eslint-disable-line
  useEffect(() => { void refreshOwned(); }, [acct.user?.id]);

  const instruments = useMemo(() => [...new Set((items ?? []).map((i) => i.instrument))].sort(), [items]);
  const mine = (items ?? []).filter((i) => owned.has(i.id));
  const shown = (items ?? []).filter((i) => (lvl === 'All' || i.level === lvl) && (inst === 'All' || i.instrument === inst)
    && (!q.trim() || `${i.title} ${i.composer} ${i.arranger}`.toLowerCase().includes(q.trim().toLowerCase())));

  const start = async (it: MarketItem, provider: 'stripe' | 'monime') => {
    setBusy(provider); setErr('');
    try { if ((await buy(it, provider)) === 'owned') { setPaying(null); onOpen(it); } }
    catch (e) { setErr(humanError(e, 'Starting the payment')); }
    setBusy('');
  };
  const askBuy = (it: MarketItem) => {
    if (!getAccount().user) { openAccount(); return; }
    setErr(''); setPaying(it);
  };

  return (
    <div className="page market">
      <div className="market-head">
        <button className="btn ghost sm" onClick={onClose}><Icon name="back" size={15} /> My Music</button>
        <h1>Marketplace</h1>
        <p className="muted">Sheet music you buy once and keep. Preview the first bars free. Not part of Pro or Plus.</p>
      </div>
      {notice && <div className="card market-notice">{notice}</div>}
      {err && <p className="small tip">{err}</p>}

      {mine.length > 0 && (
        <div className="card">
          <div className="card-head"><b>Yours</b><span className="muted small">{mine.length} bought</span></div>
          <div className="lib">{mine.map((it) => (
            <div key={it.id} className="lib-row">
              <button className="link-row" onClick={() => onOpen(it)}><Icon name="note" size={15} /> <b>{it.title}</b> <span className="muted">{it.composer}</span></button>
              <button className="btn" onClick={() => onPdf(it)}><Icon name="download" size={14} /> PDF</button>
            </div>
          ))}</div>
        </div>
      )}

      <div className="card">
        <div className="shelf-top">
          <div className="shelf-title"><b>For sale</b><small className="muted">{items ? `${shown.length} ${shown.length === 1 ? 'piece' : 'pieces'}` : 'Loading'}</small></div>
          <div className="shelf-filters">
            <input className="market-search" placeholder="Search title or composer" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the marketplace" />
            <Select value={lvl} aria-label="Level" onChange={(e) => setLvl(e.target.value)}>
              <option value="All">All levels</option>{LEVELS.map((l) => <option key={l}>{l}</option>)}
            </Select>
            {instruments.length > 1 && (
              <Select value={inst} aria-label="Instrument" onChange={(e) => setInst(e.target.value)}>
                <option value="All">All instruments</option>{instruments.map((l) => <option key={l}>{l}</option>)}
              </Select>
            )}
          </div>
        </div>
        {items && items.length === 0 && !err && <p className="muted">Nothing for sale yet. New pieces will show up here.</p>}
        {items && items.length > 0 && shown.length === 0 && <p className="muted">No pieces match. Try All levels, or a shorter search.</p>}
        <div className="sheet-grid">
          {shown.map((it) => {
            const have = owned.has(it.id);
            const fresh = Date.now() - new Date(it.created_at).getTime() < 30 * 86400000;
            const canPreview = !!it.preview_path && it.preview_bars > 0;
            return (
              <div key={it.id} className="sheet-item">
                <button className="sheet-cover" onClick={() => (have ? onOpen(it) : canPreview ? onPreview(it) : askBuy(it))}
                  aria-label={have ? `Open ${it.title}` : `Preview ${it.title}`}>
                  {it.cover_path ? <img src={publicUrl(it.cover_path)} alt="" loading="lazy" />
                    : it.preview_path ? <SheetThumb id={it.id} xmlUrl={publicUrl(it.preview_path)} title={it.title} composer={it.composer} />
                    : <div className="sheet-thumb"><span className="sheet-thumb-title">{it.title}</span></div>}
                  {fresh && !have && <span className="sheet-new">New</span>}
                  {have && <span className="sheet-new owned"><Icon name="check" size={12} /> Yours</span>}
                </button>
                <div className="sheet-info">
                  <b title={it.description || undefined}>{it.title}</b>
                  <small className="muted">{[it.composer, it.arranger && `arr. ${it.arranger}`].filter(Boolean).join(' · ') || 'Auxa'}</small>
                  <span className="market-meta"><span className="market-lvl">{it.level}</span> {it.instrument} · {it.bars} bars</span>
                </div>
                <div className="sheet-actions">
                  {have
                    ? <><button className="btn lime" onClick={() => onOpen(it)}><Icon name="play" size={14} /> Open</button>
                        <button className="btn" onClick={() => onPdf(it)} aria-label={`Download the PDF of ${it.title}`}><Icon name="download" size={14} /> PDF</button></>
                    : <>{canPreview && <button className="btn" onClick={() => onPreview(it)}><Icon name="ear" size={14} /> Preview</button>}
                        {storeBilling ? null : <button className="btn lime" onClick={() => askBuy(it)}>{usd(it.price_usd_cents)} · Buy</button>}</>}
                </div>
                {!have && storeBilling && <small className="muted">Buying in this app is coming soon.</small>}
                {it.rights && <small className="market-rights">{it.rights}</small>}
              </div>
            );
          })}
        </div>
      </div>

      {paying && (
        <div className="sheet-back" onClick={() => !busy && setPaying(null)}>
          <div className="sheet market-pay" role="dialog" aria-label={`Buy ${paying.title}`} onClick={(e) => e.stopPropagation()}>
            <b className="market-pay-title">{paying.title}</b>
            <p className="muted small">Yours to keep: play, practice and listen to the whole piece, and download the PDF. It stays with your account on every device.</p>
            <button className="btn lime wide" disabled={!!busy} onClick={() => start(paying, 'stripe')}>{busy === 'stripe' ? 'Opening…' : `Card · ${usd(paying.price_usd_cents)}`}</button>
            <button className="btn dark wide" disabled={!!busy} onClick={() => start(paying, 'monime')}>{busy === 'monime' ? 'Opening…' : `Mobile money · ${sle(paying.price_sle_minor)}`}</button>
            <button className="btn ghost wide" disabled={!!busy} onClick={() => setPaying(null)}>Not now</button>
            {err && <p className="small tip">{err}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
