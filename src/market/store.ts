// The marketplace: sheet music you buy once (card or mobile money), separate from Pro and Plus.
// Full scores live in private storage that only buyers can read; anyone can hear the first bars.
import { useSyncExternalStore } from 'react';
import { callFn, getAccount, supabase } from '../account/store';
import { SUPABASE_URL } from '../account/config';

export interface MarketItem {
  id: string; title: string; composer: string; arranger: string; level: 'Beginner' | 'Intermediate' | 'Advanced';
  instrument: string; description: string; rights: string; bars: number; preview_bars: number;
  price_usd_cents: number; price_sle_minor: number; file_path: string; preview_path: string | null; cover_path: string | null;
  published: boolean; created_at: string;
}

const COLS = 'id,title,composer,arranger,level,instrument,description,rights,bars,preview_bars,price_usd_cents,price_sle_minor,file_path,preview_path,cover_path,published,created_at';
export const publicUrl = (path: string | null) => (path ? `${SUPABASE_URL}/storage/v1/object/public/market-public/${path.split('/').map(encodeURIComponent).join('/')}` : '');
export const usd = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
export const sle = (minor: number) => `SLE ${(minor / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

// ---- what you own (kept in memory, refreshed on sign-in and after a purchase) ----
let owned = new Set<string>();
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
export const useOwned = () => useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => owned);

export async function listItems(all = false): Promise<MarketItem[]> {
  let q = (await supabase()).from('market_items').select(COLS).order('created_at', { ascending: false });
  if (!all) q = q.eq('published', true);
  const { data, error } = await q;
  if (error) throw error;
  return data as MarketItem[];
}

export async function refreshOwned(): Promise<Set<string>> {
  if (!getAccount().user) { owned = new Set(); emit(); return owned; }
  const { data } = await (await supabase()).from('market_purchases').select('item_id').eq('user_id', getAccount().user!.id).is('refunded_at', null);
  owned = new Set((data ?? []).map((r: { item_id: string }) => r.item_id));
  emit();
  return owned;
}

/** The free preview: the first bars, readable by anyone. */
export async function previewXml(it: MarketItem): Promise<string> {
  if (!it.preview_path) throw new Error('This piece has no preview.');
  const r = await fetch(publicUrl(it.preview_path));
  if (!r.ok) throw new Error("The preview didn't load. Check your connection and try again.");
  return r.text();
}

/** The whole score, for its buyer (storage refuses anyone else). Cached for this session. */
const full = new Map<string, string>();
export async function fullXml(it: MarketItem): Promise<string> {
  const hit = full.get(it.id);
  if (hit) return hit;
  const { data, error } = await (await supabase()).storage.from('market').download(it.file_path);
  if (error || !data) throw new Error("The score didn't download. Check your connection and try again.");
  const xml = await data.text();
  full.set(it.id, xml);
  return xml;
}

/** Open the provider's checkout. Returns 'owned' if you already have it. */
export async function buy(it: MarketItem, provider: 'stripe' | 'monime'): Promise<'redirect' | 'owned'> {
  const out = await callFn('market-checkout', { action: 'start', item: it.id, provider }) as { url?: string; id?: string; owned?: boolean };
  if (out.owned) { await refreshOwned(); return 'owned'; }
  try { localStorage.setItem('auxa.market.pending', JSON.stringify({ provider, id: out.id, item: it.id })); } catch { /* fine */ }
  if (out.url) location.href = out.url;
  return 'redirect';
}

/** Back from a checkout page: confirm with the provider (the webhook may also have done it). */
export async function confirmReturn(): Promise<{ item?: string; ok: boolean } | null> {
  const q = new URLSearchParams(location.search);
  const kind = q.get('market');
  if (!kind) return null;
  history.replaceState(null, '', location.pathname + location.hash);
  if (kind === 'cancel') { localStorage.removeItem('auxa.market.pending'); return { ok: false }; }
  let pending: { provider: string; id?: string; item?: string } | null = null;
  try { pending = JSON.parse(localStorage.getItem('auxa.market.pending') || 'null'); } catch { /* none */ }
  const id = kind === 'stripe' ? q.get('sid') : pending?.id;
  if (!id) return { ok: false };
  // the provider may need a moment: try a few times
  for (let i = 0; i < 4; i++) {
    const out = await callFn('market-checkout', { action: 'confirm', provider: kind, id }).catch(() => null) as { ok?: boolean; item?: string } | null;
    if (out?.ok) { localStorage.removeItem('auxa.market.pending'); await refreshOwned(); return { ok: true, item: out.item }; }
    await new Promise((r) => setTimeout(r, 2000));
  }
  await refreshOwned();
  return { ok: owned.has(pending?.item ?? ''), item: pending?.item };
}
