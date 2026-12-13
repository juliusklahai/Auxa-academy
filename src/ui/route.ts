// Where you are in the app. Each page has its own address (…/lessons, …/lessons/L1-5, …/my_music), so a refresh
// or a shared link opens the same page. The exact spot inside a lesson is kept for this browser tab.
const KEY = 'auxa.route';
export interface Route { tab: string; lesson: string | null }
const TABS = ['home', 'learn', 'music', 'voice', 'studio', 'people', 'settings', 'admin'];
const SEG: Record<string, string> = { home: 'overview', learn: 'lessons', music: 'my_music', voice: 'voice', studio: 'piano_studio', people: 'people', settings: 'settings', admin: 'admin' };
const TAB_OF = Object.fromEntries(Object.entries(SEG).map(([t, s]) => [s, t]));

/** the app's root path (set by the <base> tag in index.html), e.g. /Auxa-academy/ */
export const appRoot = () => new URL(document.baseURI).pathname;
/** the app's root as a full address, for sign-in and payment returns */
export const appHome = () => location.origin + appRoot();

/** the page the address points to */
export function routeFromPath(): Route | null {
  const root = appRoot();
  if (!location.pathname.startsWith(root)) return null;
  const [seg, id] = location.pathname.slice(root.length).split('/').filter(Boolean);
  const tab = seg ? TAB_OF[seg] : undefined;
  return tab ? { tab, lesson: id ? decodeURIComponent(id) : null } : null;
}
export function pathFor(r: Route): string {
  return appRoot() + (SEG[r.tab] ?? '') + (r.lesson ? `/${encodeURIComponent(r.lesson)}` : '');
}
/** put the page in the address bar: a new history entry when you move, so the back button works */
export function showRoute(r: Route, replace = false) {
  const path = pathFor(r);
  if (path === location.pathname) return;
  const url = path + (replace ? location.search : '') + location.hash;
  if (replace) history.replaceState(null, '', url); else history.pushState(null, '', url);
}

export function readRoute(): Route | null {
  const fromPath = routeFromPath();
  if (fromPath) return fromPath;
  try { const r = JSON.parse(sessionStorage.getItem(KEY) ?? 'null'); return r && TABS.includes(r.tab) ? r : null; } catch { return null; }
}
export function writeRoute(r: Route) { try { sessionStorage.setItem(KEY, JSON.stringify(r)); } catch { /* private mode */ } }

/** a lesson's own place (hub, a teaching step, or an exercise) */
const LKEY = 'auxa.lessonPlace';
export interface LessonPlace { id: string; phase: 'hub' | 'teach' | 'practice'; ex: number; step: number }
export function readPlace(id: string): LessonPlace | null {
  try { const p = JSON.parse(sessionStorage.getItem(LKEY) ?? 'null'); return p && p.id === id ? p : null; } catch { return null; }
}
export function writePlace(p: LessonPlace) { try { sessionStorage.setItem(LKEY, JSON.stringify(p)); } catch { /* private mode */ } }
