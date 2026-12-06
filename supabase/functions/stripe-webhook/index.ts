// Stripe tells us about subscription changes. The paid period (+ 2 days grace) goes to pro_until or
// plus_until depending on which price the subscription is on (so portal upgrades/downgrades just work).
import Stripe from 'npm:stripe@17';
import { admin, creditMarket } from '../_shared/util.ts';

const STRIPE_KEY = Deno.env.get('STRIPE_SECRET_KEY');
// a placeholder until the key is added, so the function still starts and can say card payments aren't set up
const stripe = new Stripe(STRIPE_KEY ?? 'sk_not_set', { apiVersion: '2025-02-24.acacia' });
const crypto = Stripe.createSubtleCryptoProvider();
// every price that means Plus (monthly and yearly); everything else on a subscription means Pro
const PLUS_PRICES = new Set([Deno.env.get('STRIPE_PRICE_PLUS'), Deno.env.get('STRIPE_PRICE_PLUS_YEAR')].filter(Boolean));
const isPlus = (sub: Stripe.Subscription) => sub.items.data.some((i) => PLUS_PRICES.has(i.price.id));
const LIFETIME = '2999-12-31T00:00:00Z';
const forLife = (d?: string | null) => !!d && new Date(d).getFullYear() >= 2900;

Deno.serve(async (req) => {
  if (!STRIPE_KEY) return new Response('Stripe is not set up', { status: 503 });
  const sig = req.headers.get('Stripe-Signature') ?? '';
  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(body, sig, Deno.env.get('STRIPE_WEBHOOK_SECRET')!, undefined, crypto);
  } catch (e) {
    return new Response(`Bad signature: ${(e as Error).message}`, { status: 400 });
  }
  const db = admin();
  const sync = async (subId: string) => {
    const sub = await stripe.subscriptions.retrieve(subId);
    const userId = sub.metadata.user_id;
    if (!userId) return;
    const active = ['active', 'trialing', 'past_due'].includes(sub.status);
    const end = new Date((sub.current_period_end + 2 * 86400) * 1000).toISOString();
    const tier = isPlus(sub) ? 'plus' : 'pro';
    const { data: prof } = await db.from('profiles').select('stripe_tier,plus_until').eq('id', userId).single();
    const dates: Record<string, string> = tier === 'plus' ? { plus_until: end } : { pro_until: end };
    // card downgrade Plus -> Pro: Plus ends now (Stripe prorates the money). Mobile money passes are untouched.
    if (tier === 'pro' && prof?.stripe_tier === 'plus') dates.plus_until = new Date().toISOString();
    // Plus for life is never shortened by a subscription
    if (forLife(prof?.plus_until)) delete dates.plus_until;
    await db.from('profiles').update({
      stripe_subscription_id: sub.id, stripe_status: sub.status, stripe_tier: tier,
      ...(active ? { ...dates, pro_source: 'stripe' } : {}),
    }).eq('id', userId);
  };
  switch (event.type) {
    case 'checkout.session.completed': {
      const s = event.data.object as Stripe.Checkout.Session;
      if (s.subscription) await sync(String(s.subscription));
      // Plus for life (one payment): forever, and any card subscription stops at the end of its paid period
      if (s.mode === 'payment' && s.metadata?.kind === 'lifetime' && s.payment_status === 'paid' && s.metadata.user_id) {
        const uid = s.metadata.user_id;
        const { data: prof } = await db.from('profiles').select('stripe_subscription_id').eq('id', uid).single();
        await db.from('profiles').update({ plus_until: LIFETIME, pro_source: 'stripe', stripe_tier: 'plus' }).eq('id', uid);
        if (prof?.stripe_subscription_id) await stripe.subscriptions.update(prof.stripe_subscription_id, { cancel_at_period_end: true }).catch(() => null);
        await db.from('payments').upsert({ user_id: uid, provider: 'stripe', external_id: s.id, plan: 'plus_life', amount_minor: s.amount_total, currency: s.currency }, { onConflict: 'provider,external_id', ignoreDuplicates: true });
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
        await db.from('payments').upsert({ user_id: sub.metadata.user_id, provider: 'stripe', external_id: inv.id, plan: isPlus(sub) ? 'plus' : 'pro', amount_minor: inv.amount_paid, currency: inv.currency }, { onConflict: 'provider,external_id', ignoreDuplicates: true });
      }
      break;
    }
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      await sync((event.data.object as Stripe.Subscription).id);
      break;
  }
  return new Response('ok');
});
