// Mobile money / local card payment through Monime: buys a 1-month or 12-month Pro or Plus pass (no auto-renewal).
// { action: 'available' } lists the passes whose prices are set, so the app only shows those.
import { APP_URL, caller, cors, json } from '../_shared/util.ts';

const PASSES: Record<string, { name: string; env: string }> = {
  pass_pro: { name: 'Auxa Pro, 1 month', env: 'MONIME_PRICE_PRO' },
  pass_plus: { name: 'Auxa Plus, 1 month', env: 'MONIME_PRICE_PLUS' },
  pass_pro_year: { name: 'Auxa Pro, 12 months', env: 'MONIME_PRICE_PRO_YEAR' },
  pass_plus_year: { name: 'Auxa Plus, 12 months', env: 'MONIME_PRICE_PLUS_YEAR' },
};
const ready = () => !!Deno.env.get('MONIME_ACCESS_TOKEN') && !!Deno.env.get('MONIME_SPACE_ID');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const { plan, action } = await req.json().catch(() => ({})) as { plan?: string; action?: string };
  if (action === 'available') return json({ plans: ready() ? Object.keys(PASSES).filter((k) => Number.isFinite(Number(Deno.env.get(PASSES[k].env) ?? NaN))) : [] });
  const user = await caller(req);
  if (!user) return json({ error: 'Please sign in first.' }, 401);
  const pass = PASSES[plan ?? ''];
  const value = Number(Deno.env.get(pass?.env ?? '') ?? NaN); // in minor units of SLE (100 = SLE 1)
  if (!pass || !Number.isFinite(value)) return json({ error: "That plan isn't available right now." }, 400);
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
