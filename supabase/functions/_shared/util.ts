// Shared helpers for the Edge Functions (Deno).
import { createClient } from 'npm:@supabase/supabase-js@2';

export const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('APP_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-return-to',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

/** Service-role client: bypasses row level security. Server only. */
export const admin = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

/** The signed-in user calling the function (from the Authorization header). */
export async function caller(req: Request) {
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false } });
  const { data } = await sb.auth.getUser();
  return data.user ?? null;
}

const BASE_URL = Deno.env.get('APP_URL') ?? 'https://juliusklahai.github.io/Auxa-academy/';
/** Where to send people back to: the page they came from (live or /preview/), but only inside our own site. */
export const APP_URL = (req?: Request) => {
  const r = req?.headers.get('x-return-to') ?? '';
  return r.startsWith(BASE_URL) && !r.includes('?') ? r : BASE_URL;
};

/** Record a marketplace purchase once (the same payment twice does nothing; a refunded piece can be bought again).
 *  A database failure throws, so a webhook answers 500 and the provider tries again later. */
export async function creditMarket(p: { user: string; item: string; provider: 'stripe' | 'monime'; external: string; amount: number | null; currency: string }) {
  const { data, error } = await admin().rpc('credit_market', { p_user: p.user, p_item: p.item, p_provider: p.provider, p_external: p.external, p_amount: p.amount, p_currency: p.currency });
  if (error) throw new Error(`credit_market: ${error.message}`);
  return data as string;
}

/** Note a webhook delivery. Returns false when this exact event was already handled (a retry or a replay). */
export async function firstDelivery(provider: 'stripe' | 'monime', id: string, type: string) {
  const db = admin();
  const { data } = await db.from('webhook_events').select('processed_at').eq('provider', provider).eq('event_id', id).maybeSingle();
  if (data?.processed_at) return false;
  if (!data) await db.from('webhook_events').insert({ provider, event_id: id, type });
  return true;
}
export async function deliveryDone(provider: 'stripe' | 'monime', id: string, error?: string) {
  await admin().from('webhook_events').update(error ? { error: error.slice(0, 500) } : { processed_at: new Date().toISOString(), error: null }).eq('provider', provider).eq('event_id', id);
}
/** An entry in the audit log (payment functions; the actor is the system). */
export async function audit(action: string, target: string | null, detail?: unknown) {
  await admin().from('audit_log').insert({ action, target, detail: detail ?? null });
}
