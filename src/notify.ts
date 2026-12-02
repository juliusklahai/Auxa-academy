// Notifications: a daily practice reminder (Android app) and news from Auxa (everywhere).
// The Android app schedules both itself (Notify.kt), so they arrive even when the app is closed.
// In a browser, news shows in the app's news panel (and as a browser notification if allowed).
import { native, onNativeNotify } from './native/bridge';
import { ACCOUNTS_ENABLED, SUPABASE_ANON_KEY, SUPABASE_URL } from './account/config';
import { supabase } from './account/store';
import { currentPlan } from './outsideNow';

export interface News { id: number; title: string; body: string; created_at: string; published?: boolean }
export const canRemind = () => !!native?.notifyConfigure;

const SEEN = 'auxa.news.seen';
export const lastSeen = () => Number(localStorage.getItem(SEEN) ?? 0);
export function markSeen(id: number) { localStorage.setItem(SEEN, String(Math.max(lastSeen(), id))); native?.notifySeen?.(id); }

/** Apply the learner's notification settings to the Android app. */
export function applyNotify(s: { remindOn: boolean; remindTime: string; newsOn: boolean }) {
  if (!native?.notifyConfigure) return;
  const [h, m] = (s.remindTime || '18:00').split(':').map(Number);
  native.notifyConfigure(JSON.stringify({
    on: s.remindOn, hour: h || 0, minute: m || 0,
    title: 'Five minutes at the piano?', body: 'A few minutes today keeps your hands remembering.',
    // what each day's reminder says, written from where you are now (src/outside.ts)
    plan: currentPlan(),
    news: s.newsOn && ACCOUNTS_ENABLED, url: SUPABASE_URL, key: SUPABASE_ANON_KEY,
  }));
}

/** Ask for permission to show notifications (Android 13+ / browsers). */
export function askPermission(): Promise<boolean> {
  if (native?.notifyRequest) return new Promise((res) => { onNativeNotify(res); native!.notifyRequest!(); });
  if (typeof Notification !== 'undefined') return Notification.requestPermission().then((p) => p === 'granted');
  return Promise.resolve(false);
}
export function permission(): 'granted' | 'ask' | 'none' {
  if (native?.notifyStatus) return native.notifyStatus() === 'granted' ? 'granted' : 'ask';
  if (typeof Notification === 'undefined') return 'none';
  return Notification.permission === 'granted' ? 'granted' : 'ask';
}

/**
 * Instant news in a browser (Web Push): subscribe this browser so a news post arrives the moment it is
 * published, even with Auxa closed. Needs notification permission and the site's service worker
 * (on iPhone, only once Auxa is added to the home screen). The Android app uses Firebase instead.
 */
export async function enableWebPush(on: boolean): Promise<void> {
  if (native || !ACCOUNTS_ENABLED || typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return;
    const old = await reg.pushManager.getSubscription();
    const sb = await supabase();
    if (!on || Notification.permission !== 'granted') {
      if (old) { await sb.rpc('unregister_push', { p_token: old.endpoint }); await old.unsubscribe(); }
      return;
    }
    let sub = old;
    if (!sub) {
      const r = await fetch(`${SUPABASE_URL}/functions/v1/push-send?vapid=1`, { headers: { apikey: SUPABASE_ANON_KEY } });
      const { vapid } = await r.json() as { vapid?: string };
      if (!vapid) return;
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlBytes(vapid) as BufferSource });
    }
    const j = sub.toJSON();
    await sb.rpc('register_push', { p_kind: 'web', p_token: sub.endpoint, p_sub: { endpoint: j.endpoint, keys: j.keys } });
  } catch { /* push is a bonus: the news panel still works */ }
}
const b64urlBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

/** Tell the reminder the learner practiced today (no nudge needed). */
export function practisedToday() {
  const d = new Date();
  native?.notifyPractised?.(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
}

export async function fetchNews(all = false): Promise<News[]> {
  if (!ACCOUNTS_ENABLED) return [];
  const sb = await supabase();
  let q = sb.from('announcements').select('id,title,body,created_at,published').order('id', { ascending: false }).limit(30);
  if (!all) q = q.eq('published', true);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as News[];
}
export async function postNews(title: string, body: string) {
  const { error } = await (await supabase()).from('announcements').insert({ title, body });
  if (error) throw error;
}
export async function deleteNews(id: number) {
  const { error } = await (await supabase()).from('announcements').delete().eq('id', id);
  if (error) throw error;
}

/** Browser only: show news that arrived since the last visit as a notification (if allowed). */
export async function browserNewsCheck() {
  if (native || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    const n = (await fetchNews()).filter((x) => x.id > lastSeen());
    for (const x of n.slice(0, 3).reverse()) new Notification(x.title, { body: x.body, icon: 'icon-192.png', tag: `news-${x.id}` });
  } catch { /* offline */ }
}
