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

/** Record a marketplace purchase once (the same payment or the same piece twice does nothing). */
async function creditMarket(p: { user: string; item: string; provider: 'stripe' | 'monime'; external: string; amount: number | null; currency: string }) {
  const { error } = await admin().from('market_purchases').insert({ user_id: p.user, item_id: p.item, provider: p.provider, external_id: p.external, amount_minor: p.amount, currency: p.currency });
  return error ? 'already owned' : 'credited';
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
  const db = admin();
  const amount = (s.lineItems?.data ?? s.lineItems ?? []).reduce((a: number, li: { price?: { value?: number }; quantity?: number }) => a + (li.price?.value ?? 0) * (li.quantity ?? 1), 0);
  const { error } = await db.from('payments').insert({ user_id: userId, provider: 'monime', external_id: s.id, plan, amount_minor: amount || null, currency: 'SLE', days_added: DAYS[plan] });
  if (error) return { ok: true, status: 'already credited' }; // unique(provider, external_id)
  await db.rpc('extend_pro', { p_user: userId, p_days: DAYS[plan], p_source: 'monime', p_tier: TIER[plan] });
  return { ok: true, status: 'credited' };
}

const b64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
let keyPromise: Promise<CryptoKey> | null = null;
function publicKey(pem: string) {
  return (keyPromise ??= crypto.subtle.importKey('spki', b64(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']));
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
    try { if (await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, rawSig(b64(s)), data)) return true; } catch { /* try the next */ }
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
    if (id) await credit(String(id));
    return new Response('ok');
  }
  // app fallback: the signed-in learner asks us to check their latest session
  const user = await caller(req);
  if (!user) return json({ error: 'Please sign in first.' }, 401);
  if (!body?.id) return json({ error: 'Missing session id.' }, 400);
  return json(await credit(String(body.id), user.id));
});
