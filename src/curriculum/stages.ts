// Every lesson follows the same path, so a learner always knows where they are:
// Review, Learn, Watch, Guided, On your own, Play a piece, Check.
import type { Exercise, Lesson } from '../core/types';

export type StageKey = 'review' | 'learn' | 'watch' | 'guided' | 'own' | 'piece' | 'check';
export const STAGES: { key: StageKey; title: string; icon: string }[] = [
  { key: 'review', title: 'Review', icon: 'restart' },
  { key: 'learn', title: 'Learn', icon: 'play' },
  { key: 'watch', title: 'Watch', icon: 'eye' },
  { key: 'guided', title: 'Guided', icon: 'note' },
  { key: 'own', title: 'On your own', icon: 'metro' },
  { key: 'piece', title: 'Play a piece', icon: 'wave' },
  { key: 'check', title: 'Check', icon: 'award' },
];

/** a warm-up from the lesson before: something to play, the one due for review first */
export function reviewFor(lesson: Lesson, byId: (id: string) => Lesson | undefined, isDue: (id: string) => boolean): Exercise | null {
  const prev = lesson.prerequisites.map(byId).find(Boolean);
  if (!prev) return null;
  const core = prev.exercises.filter((e) => !e.backing);
  const playing = core.filter((e) => !e.drill);
  const pool = playing.length ? playing : core;
  return pool.find((e) => isDue(e.id)) ?? pool[pool.length - 1] ?? null;
}

const alone = (e: Exercise) => e.mode === 'timed' || !!e.hideLabels || (!!e.drill && e.passScore >= 90);

/** the lesson's exercises sorted into stages; together they hold every exercise exactly once */
export function stageExercises(lesson: Lesson): Record<'guided' | 'own' | 'piece' | 'check', Exercise[]> {
  const core = lesson.exercises.filter((e) => !e.backing);
  const piece = lesson.exercises.filter((e) => e.backing);
  const check = core.slice(-1);
  const rest = core.slice(0, -1);
  let guided = rest.filter((e) => !alone(e));
  let own = rest.filter(alone);
  if (!guided.length && own.length > 1) { guided = own.slice(0, 1); own = own.slice(1); }
  if (!own.length && guided.length > 1) { own = guided.slice(-1); guided = guided.slice(0, -1); }
  return { guided, own, piece, check };
}

/** the exercises in path order: review first, then guided, on your own, pieces, and the check last */
export function pathOrder(lesson: Lesson, review: Exercise | null): Exercise[] {
  const s = stageExercises(lesson);
  return [...(review ? [review] : []), ...s.guided, ...s.own, ...s.piece, ...s.check];
}

/** the first teaching step with something to watch (a hand demo), or failing that something to hear */
export function watchStep(lesson: Lesson, demoAt: (i: number) => unknown): number {
  const d = lesson.teach.findIndex((_, i) => !!demoAt(i));
  if (d >= 0) return d;
  const p = lesson.teach.findIndex((s) => s.play?.length);
  return p >= 0 ? p : 0;
}
