// stripe-checkout: paste this whole file into Supabase → Edge Functions → stripe-checkout (generated, do not edit here)
// Start a Stripe Checkout for Pro or Plus: monthly or yearly (auto-renewing; the first yearly subscription
// starts with a 7-day free trial), or Plus for life (one payment). If the person already has an active
// card subscription, a plan change switches its price instead (prorated), so nobody pays twice.
// { action: 'available' } lists the plans whose prices are set, so the app only shows those.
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
const PRICES: Record<string, string | undefined> = {
  pro: Deno.env.get('STRIPE_PRICE_PRO'), plus: Deno.env.get('STRIPE_PRICE_PLUS'),
  pro_year: Deno.env.get('STRIPE_PRICE_PRO_YEAR'), plus_year: Deno.env.get('STRIPE_PRICE_PLUS_YEAR'),
  plus_life: Deno.env.get('STRIPE_PRICE_PLUS_LIFETIME'),
};
const TRIAL_DAYS = 7;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const { plan, action } = await req.json().catch(() => ({})) as { plan?: string; action?: string };
  if (action === 'available') return json({ plans: STRIPE_KEY ? Object.keys(PRICES).filter((k) => PRICES[k]) : [] });
  if (!STRIPE_KEY) return json({ error: "Card payments aren't set up yet. Try mobile money, or try again later." }, 503);
  const user = await caller(req);
  if (!user) return json({ error: 'Please sign in first.' }, 401);
  // only our own plan names (an odd name like __proto__ never reaches Stripe)
  const price = typeof plan === 'string' && Object.hasOwn(PRICES, plan) ? PRICES[plan] : undefined;
  if (!plan || !price) return json({ error: "That plan isn't available right now." }, 400);
  const db = admin();
  const { data: prof } = await db.from('profiles').select('stripe_customer_id,stripe_subscription_id,email,plus_until').eq('id', user.id).single();
  const tier = plan.startsWith('plus') ? 'plus' : 'pro';

  // Plus for life: one payment. Any card subscription stops at the end of its paid period (the webhook does it).
  if (plan === 'plus_life') {
    if (prof?.plus_until && new Date(prof.plus_until).getFullYear() >= 2900) return json({ error: 'You already have Plus for life.' }, 400);
    const customer = await customerFor(db, user, prof);
    const session = await stripe.checkout.sessions.create({
      mode: 'payment', customer, line_items: [{ price, quantity: 1 }], client_reference_id: user.id,
      metadata: { kind: 'lifetime', user_id: user.id, plan }, payment_intent_data: { metadata: { kind: 'lifetime', user_id: user.id, plan } },
      allow_promotion_codes: true, success_url: `${APP_URL(req)}?pro=success`, cancel_url: `${APP_URL(req)}?pro=cancel`,
    });
    return json({ url: session.url });
  }

  if (prof?.stripe_subscription_id) {
    const sub = await stripe.subscriptions.retrieve(prof.stripe_subscription_id).catch(() => null);
    if (sub && ['active', 'trialing', 'past_due'].includes(sub.status)) {
      const item = sub.items.data[0];
      if (item.price.id !== price) {
        await stripe.subscriptions.update(sub.id, {
          items: [{ id: item.id, price }], proration_behavior: 'always_invoice', cancel_at_period_end: false,
          metadata: { ...sub.metadata, plan: tier },
        });
      }
      return json({ url: `${APP_URL(req)}?pro=success` }); // the webhook updates the plan
    }
  }

  const customer = await customerFor(db, user, prof);
  // the free week is for a first yearly subscription only
  const hadOne = (await stripe.subscriptions.list({ customer, status: 'all', limit: 1 })).data.length > 0;
  const trial = plan.endsWith('_year') && !hadOne ? { trial_period_days: TRIAL_DAYS } : {};
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription', customer, line_items: [{ price, quantity: 1 }], client_reference_id: user.id,
    subscription_data: { metadata: { user_id: user.id, plan: tier }, ...trial }, allow_promotion_codes: true,
    success_url: `${APP_URL(req)}?pro=success`, cancel_url: `${APP_URL(req)}?pro=cancel`,
  });
  return json({ url: session.url });
});

async function customerFor(db: ReturnType<typeof admin>, user: { id: string; email?: string }, prof: { stripe_customer_id?: string | null; email?: string | null } | null): Promise<string> {
  if (prof?.stripe_customer_id) return prof.stripe_customer_id;
  const id = (await stripe.customers.create({ email: prof?.email ?? user.email, metadata: { user_id: user.id } })).id;
  await db.from('profiles').update({ stripe_customer_id: id }).eq('id', user.id);
  return id;
}
