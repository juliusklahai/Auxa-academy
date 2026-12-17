// market-checkout: paste this whole file into Supabase → Edge Functions → market-checkout (generated, do not edit here)
// Buy one marketplace piece (a one-time payment, separate from Pro and Plus).
//   { action: 'start', item, provider: 'stripe' | 'monime' } -> { url } to the provider's checkout, or { owned: true }
//   { action: 'confirm', provider, id } -> re-reads the payment from the provider and records the purchase
// The Stripe webhook and the Monime webhook record purchases too; whichever comes first wins, once.
// Prices always come from the database, never from the app.
// a placeholder until the key is added, so the function still starts and can say card payments aren't set up
import Stripe from 'npm:stripe@17';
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
const STRIPE_KEY = Deno.env.get('STRIPE_SECRET_KEY');
const stripe = new Stripe(STRIPE_KEY ?? 'sk_not_set', { apiVersion: '2025-02-24.acacia' });
const MONIME = () => ({ Authorization: `Bearer ${Deno.env.get('MONIME_ACCESS_TOKEN')}`, 'Monime-Space-Id': Deno.env.get('MONIME_SPACE_ID')! });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try { return await serve(req); }
  catch { return json({ error: 'Something went wrong. Please try again in a moment.' }, 500); }
});

async function serve(req: Request): Promise<Response> {
  const user = await caller(req);
  if (!user) return json({ error: 'Sign in first, so the piece stays yours on every device.' }, 401);
  const body = await req.json().catch(() => ({})) as { action?: string; item?: string; provider?: string; id?: string };
  const db = admin();

  if (body.action === 'confirm') {
    if (body.provider === 'stripe' && body.id) {
      if (!STRIPE_KEY) return json({ ok: false, status: 'card payments not set up' });
      const s = await stripe.checkout.sessions.retrieve(body.id).catch(() => null);
      if (!s || s.payment_status !== 'paid' || s.metadata?.kind !== 'market' || s.metadata.user_id !== user.id) return json({ ok: false, status: s?.payment_status ?? 'unknown' });
      return json({ ok: true, item: s.metadata.item_id, status: await creditMarket({ user: user.id, item: s.metadata.item_id, provider: 'stripe', external: s.id, amount: s.amount_total, currency: s.currency ?? 'usd' }) });
    }
    if (body.provider === 'monime' && body.id) {
      const r = await fetch(`https://api.monime.io/v1/checkout-sessions/${encodeURIComponent(body.id)}`, { headers: MONIME() });
      const s = (await r.json().catch(() => null))?.result;
      if (!s || s.status !== 'completed' || s.metadata?.kind !== 'market' || s.metadata.user_id !== user.id) return json({ ok: false, status: s?.status ?? 'unknown' });
      const amount = (s.lineItems?.data ?? s.lineItems ?? []).reduce((a: number, li: { price?: { value?: number }; quantity?: number }) => a + (li.price?.value ?? 0) * (li.quantity ?? 1), 0);
      return json({ ok: true, item: s.metadata.item_id, status: await creditMarket({ user: user.id, item: s.metadata.item_id, provider: 'monime', external: s.id, amount: amount || null, currency: 'SLE' }) });
    }
    return json({ error: 'Missing payment details.' }, 400);
  }

  // start
  if (typeof body.item !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.item)) return json({ error: "This piece isn't for sale right now." }, 404);
  const { data: item } = await db.from('market_items').select('id,title,composer,price_usd_cents,price_sle_minor,published').eq('id', body.item).single();
  if (!item || !item.published) return json({ error: "This piece isn't for sale right now." }, 404);
  const { data: owned } = await db.from('market_purchases').select('id').eq('user_id', user.id).eq('item_id', item.id).is('refunded_at', null).maybeSingle();
  if (owned) return json({ owned: true });
  const meta = { kind: 'market', user_id: user.id, item_id: item.id };
  const back = APP_URL(req);

  if (body.provider === 'stripe') {
    if (!(item.price_usd_cents > 0)) return json({ error: "This piece can't be bought by card right now." }, 400);
    if (!STRIPE_KEY) return json({ error: "Card payments aren't set up yet. Try mobile money for now." }, 503);
    const { data: prof } = await db.from('profiles').select('stripe_customer_id,email').eq('id', user.id).single();
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      ...(prof?.stripe_customer_id ? { customer: prof.stripe_customer_id } : { customer_email: prof?.email ?? user.email }),
      line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: item.price_usd_cents, product_data: { name: item.title, description: item.composer || 'Sheet music from the Auxa marketplace' } } }],
      client_reference_id: user.id, metadata: meta, payment_intent_data: { metadata: meta },
      success_url: `${back}?market=stripe&sid={CHECKOUT_SESSION_ID}`, cancel_url: `${back}?market=cancel`,
    });
    return json({ url: session.url, id: session.id });
  }
  if (body.provider === 'monime') {
    if (!(item.price_sle_minor > 0)) return json({ error: "This piece can't be bought with mobile money right now." }, 400);
    const res = await fetch('https://api.monime.io/v1/checkout-sessions', {
      method: 'POST',
      headers: { ...MONIME(), 'Idempotency-Key': crypto.randomUUID(), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: item.title.slice(0, 100), reference: `${user.id}:m:${item.id}`.slice(0, 255),
        lineItems: [{ type: 'custom', name: item.title.slice(0, 100), price: { currency: 'SLE', value: item.price_sle_minor }, quantity: 1 }],
        successUrl: `${back}?market=monime`, cancelUrl: `${back}?market=cancel`, metadata: meta,
      }),
    });
    const out = await res.json().catch(() => null);
    if (!res.ok || !out?.result?.redirectUrl) return json({ error: "Mobile money couldn't start the payment. Try again in a moment." }, 502);
    return json({ url: out.result.redirectUrl, id: out.result.id });
  }
  return json({ error: 'Choose card or mobile money.' }, 400);
}
