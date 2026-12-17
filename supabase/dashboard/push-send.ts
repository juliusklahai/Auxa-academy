// push-send: paste this whole file into Supabase → Edge Functions → push-send (generated, do not edit here)
// push-send: sends a news post to every phone (Firebase) and browser (Web Push) the moment it is published.
// Called by the database when a news post is published (header x-push-secret, from push_config).
// GET ?vapid returns the browser push public key (made on first use and kept in push_config).
// Secret needed for phones: FCM_SERVICE_ACCOUNT (the Firebase service account JSON). Browsers need none.
import webpush from 'npm:web-push@3.6.7';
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
type Device = { id: number; kind: 'fcm' | 'web'; token: string; sub: { endpoint: string; keys: { p256dh: string; auth: string } } | null };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' } });
  const db = admin();
  const cfg = await vapid(db);

  if (req.method === 'GET') return json({ vapid: cfg.vapid_public });

  if (req.headers.get('x-push-secret') !== cfg.trigger_secret) return json({ error: 'not allowed' }, 401);
  const { id, title, body } = await req.json() as { id: number; title: string; body: string };
  const { data } = await db.from('push_devices').select('id,kind,token,sub');
  const devices = (data ?? []) as Device[];
  const gone: number[] = [];
  let sent = 0;

  // browsers
  webpush.setVapidDetails('mailto:hello@auxa.academy', cfg.vapid_public, cfg.vapid_private);
  const payload = JSON.stringify({ id, title, body });
  await Promise.all(devices.filter((d) => d.kind === 'web' && d.sub).map(async (d) => {
    try { await webpush.sendNotification(d.sub!, payload, { TTL: 86400, urgency: 'normal' }); sent++; }
    catch (e) { const s = (e as { statusCode?: number }).statusCode; if (s === 404 || s === 410) gone.push(d.id); }
  }));

  // phones
  const sa = Deno.env.get('FCM_SERVICE_ACCOUNT');
  const phones = devices.filter((d) => d.kind === 'fcm');
  if (sa && phones.length) {
    const acct = JSON.parse(sa) as { client_email: string; private_key: string; project_id: string };
    const token = await googleToken(acct);
    const url = `https://fcm.googleapis.com/v1/projects/${acct.project_id}/messages:send`;
    // data-only, high priority: the app shows it itself, the same way whether it is open or closed
    for (let i = 0; i < phones.length; i += 50) {
      await Promise.all(phones.slice(i, i + 50).map(async (d) => {
        const r = await fetch(url, {
          method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: { token: d.token, data: { id: String(id), title, body }, android: { priority: 'high', ttl: '86400s' } } }),
        });
        if (r.ok) sent++;
        else if (r.status === 404 || (await r.text()).includes('UNREGISTERED')) gone.push(d.id);
      }));
    }
  }

  if (gone.length) await db.from('push_devices').delete().in('id', gone);
  return json({ sent, removed: gone.length, devices: devices.length, phones: sa ? 'on' : 'FCM_SERVICE_ACCOUNT not set' });
});

/** The browser push keys: made once, then kept. */
async function vapid(db: ReturnType<typeof admin>) {
  const { data } = await db.from('push_config').select('vapid_public,vapid_private,trigger_secret').eq('id', 1).single();
  if (data?.vapid_public && data.vapid_private) return data as { vapid_public: string; vapid_private: string; trigger_secret: string };
  const k = webpush.generateVAPIDKeys();
  await db.from('push_config').update({ vapid_public: k.publicKey, vapid_private: k.privateKey }).eq('id', 1);
  return { vapid_public: k.publicKey, vapid_private: k.privateKey, trigger_secret: data?.trigger_secret ?? '' };
}

/** A short-lived Google access token for Firebase, signed with the service account's key. */
async function googleToken(a: { client_email: string; private_key: string }): Promise<string> {
  const b64u = (b: ArrayBuffer | Uint8Array | string) => {
    const bytes = typeof b === 'string' ? new TextEncoder().encode(b) : new Uint8Array(b as ArrayBuffer);
    return btoa(String.fromCharCode(...bytes)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  };
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64u(JSON.stringify({ iss: a.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const pem = a.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${claim}`));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${head}.${claim}.${b64u(sig)}`,
  });
  const j = await r.json() as { access_token?: string; error_description?: string };
  if (!j.access_token) throw new Error(j.error_description || 'no Google token');
  return j.access_token;
}
