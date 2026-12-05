// Stripe's hosted page where subscribers change plan, update the card or cancel.
import Stripe from 'npm:stripe@17';
import { admin, APP_URL, caller, cors, json } from '../_shared/util.ts';

const STRIPE_KEY = Deno.env.get('STRIPE_SECRET_KEY');
// a placeholder until the key is added, so the function still starts and can say card payments aren't set up
const stripe = new Stripe(STRIPE_KEY ?? 'sk_not_set', { apiVersion: '2025-02-24.acacia' });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (!STRIPE_KEY) return json({ error: "Card payments aren't set up yet. Try mobile money, or try again later." }, 503);
  const user = await caller(req);
  if (!user) return json({ error: 'Please sign in first.' }, 401);
  const { data: prof } = await admin().from('profiles').select('stripe_customer_id').eq('id', user.id).single();
  if (!prof?.stripe_customer_id) return json({ error: 'No card subscription on this account.' }, 400);
  const s = await stripe.billingPortal.sessions.create({ customer: prof.stripe_customer_id, return_url: APP_URL(req) });
  return json({ url: s.url });
});
