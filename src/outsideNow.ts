// Gathers today's state for the widget and reminders (src/outside.ts) and hands it to the Android app.
import { LESSONS, PIANO_LESSONS } from './curriculum/lessons';
import { native } from './native/bridge';
import { lastPracticed, loadTrouble, localDay, reminderPlan, widgetText, type OutsideState } from './outside';
import { progress } from './ui/settings';

export function outsideState(): OutsideState {
  const next = PIANO_LESSONS.find((l) => !progress.lessonComplete(l) && progress.lessonUnlocked(l, LESSONS));
  const log = Object.keys(progress.data.practiceLog ?? {}).sort();
  return { streak: progress.streak(), lastDay: lastPracticed() || log[log.length - 1] || '', next: next?.title, trouble: loadTrouble() };
}

/** The plan the reminder follows: one message per day, written now. */
export const currentPlan = () => reminderPlan(outsideState());

/** Refresh the home-screen widget: today's text and the next two days' (in case the app stays closed). */
export function pushWidget() {
  if (!native?.widgetUpdate) return;
  const s = outsideState();
  const days = [0, 1, 2].map((k) => { const d = new Date(); d.setDate(d.getDate() + k); return localDay(d); });
  native.widgetUpdate(JSON.stringify(days.map((day) => ({ day, ...widgetText(s, day) }))));
}
