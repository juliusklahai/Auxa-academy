// monime-verify: paste this whole file into Supabase → Edge Functions → monime-verify (generated, do not edit here)
// Confirms Monime payments and credits 31 days of Pro or Plus. Called two ways:
//  1. By Monime's webhook (checkout_session.completed / payment events). Monime signs each delivery with
//     ECDSA P-256 (header Monime-Signature: t=<unix>,v1=<base64 DER>, over `${t}_${rawBody}`). When the
//     public key is set (secret MONIME_WEBHOOK_PUBLIC_KEY) unsigned, forged or stale deliveries get a 401.
//     Even a genuine payload is only a hint: the session is re-read from Monime's API below.
//  2. By the app when the learner returns from checkout (signed in), as a fallback if the webhook is late.
// We never trust the payload: the checkout session is re-read from Monime's API with our secret token,
// and it must be "completed" with our metadata. Each session can be credited only once.
// ---- webhook signature (ES256) ----
import { createClient } from 'npm:@supabase/supabase-js@2';

// ---- shared helpers ----
const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('APP_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-return-to',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

/** Service-role client: bypasses row level security. Server only. */
const admin = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

/** The signed-in user calling the function (from the Authorization header). */
async function caller(req: Request) {
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false } });
  const { data } = await sb.auth.getUser();
  return data.user ?? null;
}

const BASE_URL = Deno.env.get('APP_URL') ?? 'https://juliusklahai.github.io/Auxa-academy/';
/** Where to send people back to: the page they came from (live or /preview/), but only inside our own site. */
const APP_URL = (req?: Request) => {
  const r = req?.headers.get('x-return-to') ?? '';
  return r.startsWith(BASE_URL) && !r.includes('?') ? r : BASE_URL;
};

/** Record a marketplace purchase once (the same payment twice does nothing; a refunded piece can be bought again).
 *  A database failure throws, so a webhook answers 500 and the provider tries again later. */
async function creditMarket(p: { user: string; item: string; provider: 'stripe' | 'monime'; external: string; amount: number | null; currency: string }) {
  const { data, error } = await admin().rpc('credit_market', { p_user: p.user, p_item: p.item, p_provider: p.provider, p_external: p.external, p_amount: p.amount, p_currency: p.currency });
  if (error) throw new Error(`credit_market: ${error.message}`);
  return data as string;
}

/** Note a webhook delivery. Returns false when this exact event was already handled (a retry or a replay). */
async function firstDelivery(provider: 'stripe' | 'monime', id: string, type: string) {
  const db = admin();
  const { data } = await db.from('webhook_events').select('processed_at').eq('provider', provider).eq('event_id', id).maybeSingle();
  if (data?.processed_at) return false;
  if (!data) await db.from('webhook_events').insert({ provider, event_id: id, type });
  return true;
}
async function deliveryDone(provider: 'stripe' | 'monime', id: string, error?: string) {
  await admin().from('webhook_events').update(error ? { error: error.slice(0, 500) } : { processed_at: new Date().toISOString(), error: null }).eq('provider', provider).eq('event_id', id);
}
/** An entry in the audit log (payment functions; the actor is the system). */
async function audit(action: string, target: string | null, detail?: unknown) {
  await admin().from('audit_log').insert({ action, target, detail: detail ?? null });
}

// ---- function ----
const DAYS: Record<string, number> = { pass_pro: 31, pass_plus: 31, pass_pro_year: 366, pass_plus_year: 366 };
const TIER: Record<string, string> = { pass_pro: 'pro', pass_plus: 'plus', pass_pro_year: 'pro', pass_plus_year: 'plus' };
const H = () => ({ Authorization: `Bearer ${Deno.env.get('MONIME_ACCESS_TOKEN')}`, 'Monime-Space-Id': Deno.env.get('MONIME_SPACE_ID')! });

async function credit(sessionId: string, expectUser?: string) {
  const r = await fetch(`https://api.monime.io/v1/checkout-sessions/${encodeURIComponent(sessionId)}`, { headers: H() });
  const s = (await r.json().catch(() => null))?.result;
  if (!s || s.status !== 'completed') return { ok: false, status: s?.status ?? 'unknown' };
  // a marketplace piece (one-time payment)
  if (s.metadata?.kind === 'market' && s.metadata.user_id && s.metadata.item_id) {
    if (expectUser && expectUser !== s.metadata.user_id) return { ok: false, status: 'mismatch' };
    const paid = (s.lineItems?.data ?? s.lineItems ?? []).reduce((a: number, li: { price?: { value?: number }; quantity?: number }) => a + (li.price?.value ?? 0) * (li.quantity ?? 1), 0);
    return { ok: true, status: await creditMarket({ user: s.metadata.user_id, item: s.metadata.item_id, provider: 'monime', external: s.id, amount: paid || null, currency: 'SLE' }) };
  }
  const userId = s.metadata?.user_id, plan = s.metadata?.plan;
  if (!userId || !DAYS[plan] || (expectUser && expectUser !== userId)) return { ok: false, status: 'mismatch' };
  const amount = (s.lineItems?.data ?? s.lineItems ?? []).reduce((a: number, li: { price?: { value?: number }; quantity?: number }) => a + (li.price?.value ?? 0) * (li.quantity ?? 1), 0);
  // recorded and credited in one step: never paid-but-not-credited, never credited twice
  const { data, error } = await admin().rpc('credit_pass', { p_user: userId, p_external: s.id, p_plan: plan, p_days: DAYS[plan], p_tier: TIER[plan], p_amount: amount || null, p_currency: 'SLE' });
  if (error) throw new Error(`credit_pass: ${error.message}`);
  return { ok: true, status: data as string };
}

const b64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
let keyPromise: Promise<CryptoKey> | null = null;
function publicKey(pem: string) {
  return (keyPromise ??= crypto.subtle.importKey('spki', b64(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')) as BufferSource, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']));
}
/** DER (SEQUENCE of two INTEGERs) to the raw 64-byte r||s Web Crypto expects; a raw signature passes through */
function rawSig(sig: Uint8Array): Uint8Array {
  if (sig.length === 64) return sig;
  if (sig[0] !== 0x30) throw new Error('not DER');
  let i = 2 + (sig[1] & 0x80 ? sig[1] & 0x7f : 0);
  const out = new Uint8Array(64);
  for (let k = 0; k < 2; k++) {
    if (sig[i++] !== 0x02) throw new Error('not DER');
    const len = sig[i++];
    let v = sig.subarray(i, i + len); i += len;
    while (v.length > 32 && v[0] === 0) v = v.subarray(1);
    if (v.length > 32) throw new Error('bad integer');
    out.set(v, k * 32 + (32 - v.length));
  }
  return out;
}
/** true when the delivery is signed by Monime and fresh (5 minutes back, 1 minute ahead) */
async function signedByMonime(header: string | null, raw: string, pem: string): Promise<boolean> {
  if (!header) return false;
  const parts = header.split(',').map((p) => p.trim().split('='));
  const t = parts.find(([k]) => k === 't')?.[1];
  const sigs = parts.filter(([k]) => k === 'v1').map(([, ...v]) => v.join('='));
  const now = Math.floor(Date.now() / 1000);
  if (!t || !/^\d+$/.test(t) || now - Number(t) > 300 || Number(t) - now > 60 || !sigs.length) return false;
  const key = await publicKey(pem);
  const data = new TextEncoder().encode(`${t}_${raw}`);
  for (const s of sigs) {
    try { if (await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, rawSig(b64(s)) as BufferSource, data)) return true; } catch { /* try the next */ }
  }
  return false;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const raw = await req.text();
  const body = (() => { try { return JSON.parse(raw); } catch { return {}; } })();
  const sigHeader = req.headers.get('Monime-Signature');
  const pem = Deno.env.get('MONIME_WEBHOOK_PUBLIC_KEY');
  if (sigHeader && pem && !(await signedByMonime(sigHeader, raw, pem))) return new Response('bad signature', { status: 401 });
  // webhook: an event from Monime (no signed-in user). Safe without a secret: credit() only acts on a
  // session that Monime's own API reports as completed, with our metadata, and only once.
  const isEvent = !!sigHeader || (!req.headers.get('Authorization')?.includes('.') && (body?.event || body?.object || body?.data));
  // with the key set, an event must carry Monime's signature
  if (isEvent && pem && !sigHeader) return new Response('missing signature', { status: 401 });
  if (isEvent) {
    const id = body?.object?.type === 'checkout_session' || String(body?.event?.name ?? '').startsWith('checkout_session') ? body?.object?.id : body?.data?.checkoutSessionId ?? body?.object?.id;
    if (!id) return new Response('ok');
    // every delivery is logged once; a failure answers 500 so Monime tries again
    const evId = String(body?.event?.id ?? body?.id ?? `${id}:${body?.event?.name ?? 'event'}`);
    if (!(await firstDelivery('monime', evId, String(body?.event?.name ?? 'event')))) return new Response('ok (already handled)');
    try { await credit(String(id)); await deliveryDone('monime', evId); }
    catch (e) { await deliveryDone('monime', evId, (e as Error).message); return new Response('try again', { status: 500 }); }
    return new Response('ok');
  }
  // app fallback: the signed-in learner asks us to check their latest session
  const user = await caller(req);
  if (!user) return json({ error: 'Please sign in first.' }, 401);
  if (!body?.id || typeof body.id !== 'string' || body.id.length > 100) return json({ error: 'Missing session id.' }, 400);
  try { return json(await credit(body.id, user.id)); }
  catch { return json({ ok: false, status: 'try again in a moment' }, 500); }
});
