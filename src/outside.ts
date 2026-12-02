// Auxa outside the app (docs/DESIGN.md section 7): the home-screen widget and the practice reminders.
// The app decides every word here, while it is open, and hands the Android app a short plan:
// what the widget shows, and one reminder per day for the next week. The phone shows them even
// when the app is closed, and skips the reminder on a day you already practiced.
// Kept on this device only: the streak, the next lesson's title and the bar that tripped you.

export interface OutsideState {
  /** days in a row, counting today or yesterday (0 = no streak) */
  streak: number;
  /** last day you practiced, YYYY-MM-DD local ('' = never) */
  lastDay: string;
  /** the next lesson, e.g. "Reading the treble staff" */
  next?: string;
  /** the last bar that tripped you, if you have not passed it since */
  trouble?: { song: string; bar: number; day: string };
}

export interface Reminder { day: string; title: string; body: string }
export interface WidgetText { number: string; label: string; line: string; button: string }

export const localDay = (t: Date | number = new Date()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dayNum = (s: string) => { const [y, m, d] = s.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000); };
export const daysBetween = (a: string, b: string) => dayNum(b) - dayNum(a);
const addDays = (s: string, n: number) => { const [y, m, d] = s.split('-').map(Number); return localDay(new Date(y, m - 1, d + n)); };

/** The widget: one number, one line, one button. */
export function widgetText(s: OutsideState, today = localDay()): WidgetText {
  const gap = s.lastDay ? daysBetween(s.lastDay, today) : Infinity;
  const streak = gap <= 1 ? s.streak : 0;
  const next = s.next ? `Up next: ${s.next}` : 'Pick a song you like.';
  if (gap === 0) return { number: String(streak), label: streak === 1 ? 'day' : 'days in a row', line: 'Done for today. Nice work.', button: 'Play more' };
  if (gap === 1) return { number: String(streak), label: streak === 1 ? 'day' : 'days in a row', line: s.trouble && s.trouble.day === s.lastDay ? `Bar ${s.trouble.bar} of ${s.trouble.song}, slowly?` : next, button: 'Practice' };
  return { number: '0', label: 'days', line: s.lastDay ? `${next}. Five minutes is enough.` : 'Five minutes is enough to start.', button: 'Practice' };
}

/**
 * One reminder per day for the next week, written from where you are now. Specific (the bar, the
 * lesson), never urgent. A week without practice ends with one honest last message, then silence
 * until you play again.
 */
export function reminderPlan(s: OutsideState, today = localDay()): Reminder[] {
  if (!s.lastDay) {
    // never practiced yet: two gentle invitations, then quiet
    return [
      { day: addDays(today, 1), title: 'Five minutes at the piano?', body: 'Start with the first lesson. The hands show you where to put your fingers.' },
      { day: addDays(today, 3), title: 'Your first lesson is ready', body: 'It takes about five minutes. No reading needed yet.' },
    ];
  }
  const out: Reminder[] = [];
  const next = s.next;
  for (let k = 0; k <= 7; k++) {
    const day = addDays(today, k);
    const gap = daysBetween(s.lastDay, day);
    const r = message(gap, s, next);
    if (r) out.push({ day, ...r });
  }
  return out;
}

function message(gap: number, s: OutsideState, next?: string): { title: string; body: string } | null {
  const upNext = next ? ` ${next} is next.` : '';
  switch (gap) {
    case 1:
      if (s.trouble && s.trouble.day === s.lastDay) return { title: `Bar ${s.trouble.bar} of ${s.trouble.song}`, body: 'It tripped you yesterday. Three slow minutes today?' };
      if (s.streak >= 2) return { title: `Day ${s.streak + 1} is waiting`, body: `A few minutes keeps your ${s.streak}-day streak going.${upNext}` };
      return { title: 'Back for day two?', body: `Yesterday was a good start. A few minutes today makes it stick.${upNext}` };
    case 2:
      return { title: 'Your hands remember', body: next ? `A day off is fine. Pick up with ${next}.` : 'A day off is fine. Pick up where you left off.' };
    case 4:
      return { title: 'Five minutes, no more', body: 'Play one thing you already know, then stop if you like.' };
    case 6:
      return { title: 'Still here when you are', body: next ? `We'll start with something easy, then ${next}.` : "We'll start with something easy." };
    case 7:
      return { title: "We'll stop for now", body: "These reminders aren't helping, so this is the last one. Your progress is saved." };
    default:
      return null;
  }
}

// ---- remembered on this device ----
const TROUBLE = 'auxa.trouble.v1';
export function noteTrouble(song: string, bar: number | undefined, passed: boolean) {
  try {
    if (passed) { if (loadTrouble()?.song === song) localStorage.removeItem(TROUBLE); }
    else if (bar) localStorage.setItem(TROUBLE, JSON.stringify({ song, bar, day: localDay() }));
  } catch { /* storage blocked */ }
}
export function loadTrouble(): OutsideState['trouble'] {
  try { const t = JSON.parse(localStorage.getItem(TROUBLE) || 'null'); return t && t.song && t.bar ? t : undefined; } catch { return undefined; }
}

const LAST = 'auxa.lastday.v1';
/** The learner played a note today (local calendar day). */
export function notePracticed() { try { localStorage.setItem(LAST, localDay()); } catch { /* storage blocked */ } }
export function lastPracticed(): string { try { return localStorage.getItem(LAST) || ''; } catch { return ''; } }
