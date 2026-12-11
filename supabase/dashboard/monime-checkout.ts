// monime-checkout: paste this whole file into Supabase → Edge Functions → monime-checkout (generated, do not edit here)
// Mobile money / local card payment through Monime: buys a 1-month or 12-month Pro or Plus pass (no auto-renewal).
// Monime has no price ids: the admin sets each pass's price in the Auxa portal (table pass_prices) and the
// amount goes with the checkout. { action: 'available' } lists the passes on sale and their prices.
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
const PASSES: Record<string, { name: string }> = {
  pass_pro: { name: 'Auxa Pro, 1 month' },
  pass_plus: { name: 'Auxa Plus, 1 month' },
  pass_pro_year: { name: 'Auxa Pro, 12 months' },
  pass_plus_year: { name: 'Auxa Plus, 12 months' },
};
const ready = () => !!Deno.env.get('MONIME_ACCESS_TOKEN') && !!Deno.env.get('MONIME_SPACE_ID');
/** active pass prices from the admin portal, in minor units of SLE (100 = SLE 1) */
async function prices(): Promise<Record<string, number>> {
  const { data } = await admin().from('pass_prices').select('plan, amount_minor').eq('active', true);
  return Object.fromEntries((data ?? []).filter((r) => PASSES[r.plan] && r.amount_minor > 0).map((r) => [r.plan, r.amount_minor]));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const { plan, action } = await req.json().catch(() => ({})) as { plan?: string; action?: string };
  if (action === 'available') {
    if (!ready()) return json({ plans: [], prices: {} });
    const p = await prices();
    return json({ plans: Object.keys(p), prices: p });
  }
  const user = await caller(req);
  if (!user) return json({ error: 'Please sign in first.' }, 401);
  const pass = PASSES[plan ?? ''];
  const value = pass ? (await prices())[plan!] : undefined; // set by the admin, in minor units of SLE
  if (!pass || !value || !ready()) return json({ error: "That plan isn't available right now." }, 400);
  const res = await fetch('https://api.monime.io/v1/checkout-sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${Deno.env.get('MONIME_ACCESS_TOKEN')}`,
      'Monime-Space-Id': Deno.env.get('MONIME_SPACE_ID')!,
      'Idempotency-Key': crypto.randomUUID(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: pass.name,
      reference: `${user.id}:${plan}`.slice(0, 255),
      lineItems: [{ type: 'custom', name: pass.name, price: { currency: 'SLE', value }, quantity: 1 }],
      successUrl: `${APP_URL(req)}?pro=monime`,
      cancelUrl: `${APP_URL(req)}?pro=cancel`,
      metadata: { user_id: user.id, plan },
    }),
  });
  const out = await res.json().catch(() => null);
  if (!res.ok || !out?.result?.redirectUrl) return json({ error: 'Monime could not start the payment.', detail: out?.messages ?? null }, 502);
  return json({ url: out.result.redirectUrl, id: out.result.id });
});
