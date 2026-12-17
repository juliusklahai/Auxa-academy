// stripe-webhook: paste this whole file into Supabase → Edge Functions → stripe-webhook (generated, do not edit here)
// Stripe tells us about subscription changes. The paid period (+ 2 days grace) goes to pro_until or
// plus_until depending on which price the subscription is on (so portal upgrades/downgrades just work).
// Safety (launch audit 2026-12-17):
//  - every event is logged once in webhook_events; a retry of a handled event does nothing
//  - any database failure answers 500, so Stripe tries again (nobody is charged without getting the plan)
//  - two live subscriptions for one person (double checkout): the newer one is cancelled and refunded
//  - a refunded or disputed marketplace payment takes the piece away; refunds are written to payments
// a placeholder until the key is added, so the function still starts and can say card payments aren't set up
// every price that means Plus (monthly and yearly); everything else on a subscription means Pro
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
const crypto = Stripe.createSubtleCryptoProvider();
const PLUS_PRICES = new Set([Deno.env.get('STRIPE_PRICE_PLUS'), Deno.env.get('STRIPE_PRICE_PLUS_YEAR')].filter(Boolean));
const isPlus = (sub: Stripe.Subscription) => sub.items.data.some((i) => PLUS_PRICES.has(i.price.id));
const LIFETIME = '2999-12-31T00:00:00Z';
const forLife = (d?: string | null) => !!d && new Date(d).getFullYear() >= 2900;
const LIVE = ['active', 'trialing', 'past_due'];

/** throw on a database error, so the event is retried instead of silently lost */
function must<T extends { error: { message: string } | null }>(r: T, what: string): T {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r;
}

Deno.serve(async (req) => {
  if (!STRIPE_KEY) return new Response('Stripe is not set up', { status: 503 });
  const sig = req.headers.get('Stripe-Signature') ?? '';
  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(body, sig, Deno.env.get('STRIPE_WEBHOOK_SECRET')!, undefined, crypto);
  } catch {
    return new Response('Bad signature', { status: 400 });
  }
  if (!(await firstDelivery('stripe', event.id, event.type))) return new Response('ok (already handled)');
  try {
    await handle(event);
    await deliveryDone('stripe', event.id);
    return new Response('ok');
  } catch (e) {
    await deliveryDone('stripe', event.id, (e as Error).message);
    return new Response('try again', { status: 500 });
  }
});

async function handle(event: Stripe.Event) {
  const db = admin();

  /** a second live subscription from a double checkout: cancel it and give the money back */
  const dropDuplicate = async (dup: Stripe.Subscription, keep: string, userId: string) => {
    if (dup.status !== 'canceled') await stripe.subscriptions.cancel(dup.id).catch(() => null);
    const full = await stripe.subscriptions.retrieve(dup.id, { expand: ['latest_invoice'] });
    const inv = full.latest_invoice as Stripe.Invoice | null;
    if (inv?.payment_intent && inv.amount_paid > 0) {
      await stripe.refunds.create({ payment_intent: String(inv.payment_intent), reason: 'duplicate' }, { idempotencyKey: `dup-refund-${dup.id}` });
    }
    await audit('stripe.duplicate_subscription', userId, { cancelled: dup.id, kept: keep, refunded: inv?.amount_paid ?? 0, currency: inv?.currency });
  };

  const sync = async (subId: string) => {
    const sub = await stripe.subscriptions.retrieve(subId);
    const userId = sub.metadata.user_id;
    if (!userId) return;
    const active = LIVE.includes(sub.status);
    const { data: prof } = must(await db.from('profiles').select('stripe_tier,plus_until,stripe_subscription_id').eq('id', userId).single(), 'profile');
    const current = prof?.stripe_subscription_id;
    if (current && current !== sub.id) {
      // a cancelled or old subscription never replaces the one in use
      if (!active) return;
      const other = await stripe.subscriptions.retrieve(current).catch(() => null);
      if (other && LIVE.includes(other.status)) {
        // two live subscriptions: keep the older, cancel and refund the newer
        const [keep, drop] = other.created <= sub.created ? [other, sub] : [sub, other];
        await dropDuplicate(drop, keep.id, userId);
        if (drop.id === sub.id) return;
      }
    }
    const end = new Date((sub.current_period_end + 2 * 86400) * 1000).toISOString();
    const tier = isPlus(sub) ? 'plus' : 'pro';
    const dates: Record<string, string> = tier === 'plus' ? { plus_until: end } : { pro_until: end };
    // card downgrade Plus -> Pro: Plus ends now (Stripe prorates the money). Mobile money passes are untouched.
    if (tier === 'pro' && prof?.stripe_tier === 'plus') dates.plus_until = new Date().toISOString();
    // Plus for life is never shortened by a subscription
    if (forLife(prof?.plus_until)) delete dates.plus_until;
    must(await db.from('profiles').update({
      stripe_subscription_id: sub.id, stripe_status: sub.status, stripe_tier: tier,
      ...(active ? { ...dates, pro_source: 'stripe' } : {}),
    }).eq('id', userId), 'profile update');
  };

  /** the checkout session behind a one-time payment (marketplace piece or Plus for life) */
  const sessionFor = async (paymentIntent: string | null) => {
    if (!paymentIntent) return null;
    const list = await stripe.checkout.sessions.list({ payment_intent: paymentIntent, limit: 1 });
    return list.data[0] ?? null;
  };
  /** a refund or a dispute: write it down, and take back a marketplace piece */
  const takeBack = async (charge: Stripe.Charge, why: 'refund' | 'dispute', amount: number) => {
    const s = await sessionFor(charge.payment_intent ? String(charge.payment_intent) : null);
    const userId = s?.metadata?.user_id ?? null;
    must(await db.from('payments').upsert({
      user_id: userId, provider: 'stripe', external_id: `${why}:${charge.id}`, plan: why, amount_minor: -amount, currency: charge.currency,
    }, { onConflict: 'provider,external_id', ignoreDuplicates: true }), 'payments');
    if (s?.metadata?.kind === 'market') {
      must(await db.from('market_purchases').update({ refunded_at: new Date().toISOString() }).eq('provider', 'stripe').eq('external_id', s.id), 'market refund');
    }
    await audit(`stripe.${why}`, userId, { charge: charge.id, session: s?.id ?? null, kind: s?.metadata?.kind ?? 'subscription', amount, currency: charge.currency });
  };

  switch (event.type) {
    case 'checkout.session.completed': {
      const s = event.data.object as Stripe.Checkout.Session;
      if (s.subscription) await sync(String(s.subscription));
      // Plus for life (one payment): forever, and any card subscription stops at the end of its paid period
      if (s.mode === 'payment' && s.metadata?.kind === 'lifetime' && s.payment_status === 'paid' && s.metadata.user_id) {
        const uid = s.metadata.user_id;
        const { data: prof } = must(await db.from('profiles').select('stripe_subscription_id').eq('id', uid).single(), 'profile');
        must(await db.from('profiles').update({ plus_until: LIFETIME, pro_source: 'stripe', stripe_tier: 'plus' }).eq('id', uid), 'lifetime');
        if (prof?.stripe_subscription_id) await stripe.subscriptions.update(prof.stripe_subscription_id, { cancel_at_period_end: true }).catch(() => null);
        must(await db.from('payments').upsert({ user_id: uid, provider: 'stripe', external_id: s.id, plan: 'plus_life', amount_minor: s.amount_total, currency: s.currency }, { onConflict: 'provider,external_id', ignoreDuplicates: true }), 'payments');
      }
      // a marketplace piece (one-time payment)
      if (s.mode === 'payment' && s.metadata?.kind === 'market' && s.payment_status === 'paid' && s.metadata.user_id && s.metadata.item_id) {
        await creditMarket({ user: s.metadata.user_id, item: s.metadata.item_id, provider: 'stripe', external: s.id, amount: s.amount_total, currency: s.currency ?? 'usd' });
      }
      break;
    }
    case 'invoice.paid': {
      const inv = event.data.object as Stripe.Invoice;
      if (inv.subscription) {
        await sync(String(inv.subscription));
        const sub = await stripe.subscriptions.retrieve(String(inv.subscription));
        must(await db.from('payments').upsert({ user_id: sub.metadata.user_id, provider: 'stripe', external_id: inv.id, plan: isPlus(sub) ? 'plus' : 'pro', amount_minor: inv.amount_paid, currency: inv.currency }, { onConflict: 'provider,external_id', ignoreDuplicates: true }), 'payments');
      }
      break;
    }
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      await sync((event.data.object as Stripe.Subscription).id);
      break;
    case 'charge.refunded': {
      const c = event.data.object as Stripe.Charge;
      await takeBack(c, 'refund', c.amount_refunded);
      break;
    }
    case 'charge.dispute.created': {
      const d = event.data.object as Stripe.Dispute;
      const c = await stripe.charges.retrieve(String(d.charge));
      await takeBack(c, 'dispute', d.amount);
      break;
    }
  }
}
