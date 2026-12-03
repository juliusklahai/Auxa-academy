// Admin side of the marketplace: read an upload, cut the free preview, save and price a piece.
import { supabase } from '../account/store';
import { musicXmlText, parseMusicXml } from '../musicxml/parse';
import { previewOf } from './preview';
import type { MarketItem } from './store';

export interface Upload { xml: string; title: string; composer: string; bars: number }

/** .musicxml, .xml or .mxl -> MusicXML text plus what the score says about itself. */
export async function readUpload(f: File): Promise<Upload> {
  const xml = musicXmlText(new Uint8Array(await f.arrayBuffer()), f.name);
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error("That file isn't MusicXML. Export it again from your notation app as .musicxml or .mxl.");
  const s = parseMusicXml(doc, xml);
  return { xml, title: s.title || f.name.replace(/\.(musicxml|xml|mxl)$/i, ''), composer: s.composer || '', bars: s.measures.length };
}

export type ItemFields = Pick<MarketItem, 'title' | 'composer' | 'arranger' | 'level' | 'instrument' | 'description' | 'rights' | 'preview_bars' | 'price_usd_cents' | 'price_sle_minor' | 'published'>;

/** Create a listing: upload the full score (private), its preview and cover (public), then the row. */
export async function createItem(f: ItemFields, up: Upload, cover?: File | null): Promise<void> {
  const sb = await supabase();
  const id = crypto.randomUUID();
  const file_path = `${id}.musicxml`;
  const preview_path = `${id}/preview.musicxml`;
  const xmlBlob = (x: string) => new Blob([x], { type: 'application/vnd.recordare.musicxml+xml' });
  let e = (await sb.storage.from('market').upload(file_path, xmlBlob(up.xml), { upsert: true })).error;
  if (e) throw e;
  e = (await sb.storage.from('market-public').upload(preview_path, xmlBlob(previewOf(up.xml, f.preview_bars)), { upsert: true, cacheControl: '300' })).error;
  if (e) throw e;
  let cover_path: string | null = null;
  if (cover) {
    cover_path = `${id}/cover.${(cover.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    e = (await sb.storage.from('market-public').upload(cover_path, cover, { upsert: true, contentType: cover.type || 'image/jpeg' })).error;
    if (e) throw e;
  }
  const { error } = await sb.from('market_items').insert({ id, ...f, bars: up.bars, file_path, preview_path, cover_path });
  if (error) throw error;
}

/** Change a listing's details. A new preview length re-cuts the preview from the full score. */
export async function updateItem(it: MarketItem, f: Partial<ItemFields>, cover?: File | null): Promise<void> {
  const sb = await supabase();
  const patch: Record<string, unknown> = { ...f, updated_at: new Date().toISOString() };
  if (f.preview_bars !== undefined && f.preview_bars !== it.preview_bars) {
    const { data } = await sb.storage.from('market').download(it.file_path);
    if (data) {
      const path = it.preview_path ?? `${it.id}/preview.musicxml`;
      await sb.storage.from('market-public').upload(path, new Blob([previewOf(await data.text(), f.preview_bars)], { type: 'application/vnd.recordare.musicxml+xml' }), { upsert: true, cacheControl: '300' });
      patch.preview_path = path;
    }
  }
  if (cover) {
    const path = `${it.id}/cover-${Date.now()}.${(cover.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    const { error } = await sb.storage.from('market-public').upload(path, cover, { upsert: true, contentType: cover.type || 'image/jpeg' });
    if (error) throw error;
    patch.cover_path = path;
  }
  const { error } = await sb.from('market_items').update(patch).eq('id', it.id);
  if (error) throw error;
}

/** Give a piece to someone (a prize, a refund, a student). */
export async function giftItem(email: string, item: string): Promise<void> {
  const sb = await supabase();
  const { data: p } = await sb.from('profiles').select('id').ilike('email', email.trim()).maybeSingle();
  if (!p) throw new Error(`No account uses ${email.trim()}.`);
  const { error } = await sb.from('market_purchases').insert({ user_id: (p as { id: string }).id, item_id: item, provider: 'gift', external_id: `gift:${item}:${(p as { id: string }).id}` });
  if (error) throw new Error(error.code === '23505' ? 'They already own this piece.' : error.message);
}

export interface Sale { id: number; created_at: string; title: string; email: string | null; provider: string; amount_minor: number | null; currency: string | null }
export async function sales(): Promise<Sale[]> {
  const { data, error } = await (await supabase()).rpc('market_sales');
  if (error) throw error;
  return (data ?? []) as Sale[];
}
