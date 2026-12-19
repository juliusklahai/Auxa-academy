// The notes of a teaching step as a timed script for a live demonstration (see LiveDemo).
import type { Hand, ScoreEvent, TeachStep } from '../core/types';
import { audio } from '../audio/engine';
import { planFingering } from '../hands3d/fingering';

export interface LiveScript {
  key: string;
  events: ScoreEvent[];
  fingering: number[][];
  /** seconds; the last note ends, the hand rises, and it starts again */
  loop: number;
  lo: number;
  hi: number;
  tags?: (string | undefined)[];
  bridges?: boolean;
  lift: (h: Hand, t: number) => number;
}

const LEAD = 0.9;      // the hand settles onto the keys before the first note
const NOTE = 0.62;     // seconds per note in a run
const glide = (e0: number, e1: number, x: number) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * t * (t * (t * 6 - 15) + 10); };

/** The step's example as a script, or nothing when the step has no notes to play. */
export function stepScript(s: TeachStep, seq: number[][] | null, chordBeats: number, key: string): LiveScript | null {
  let events: ScoreEvent[];
  if (seq) {
    const len = chordBeats * 0.48;
    events = seq.map((c, i) => ({ pitches: c, beat: LEAD + i * len, beats: len * 0.94 }));
  } else if (s.play?.length) {
    events = s.sequential
      ? s.play.map((m, i) => ({ pitches: [m], beat: LEAD + i * NOTE, beats: NOTE * 0.92 }))
      : [{ pitches: [...s.play], beat: LEAD, beats: 1.6 }];
  } else return null;
  // one hand per event when all its notes sit on one side of middle C; a chord across both hands is split note by note
  events = events.map((e) => (e.pitches.every((m) => m < 60) ? { ...e, hand: 'LH' as Hand } : e.pitches.every((m) => m >= 60) ? { ...e, hand: 'RH' as Hand } : e));
  const given = s.fingers ? events.map((e, i) => e.pitches.map((_, j) => s.fingers![i]?.[j])) : undefined;
  const fingering = planFingering(events, given);
  const all = events.flatMap((e) => e.pitches);
  const lo0 = Math.min(...all), hi0 = Math.max(...all);
  const pad = Math.max(0, 14 - (hi0 - lo0)) / 2;
  const end = events[events.length - 1].beat + events[events.length - 1].beats;
  const loop = end + 1.8;
  const rise = (t: number) => 40 * (1 - glide(0.1, LEAD - 0.1, t)) + 40 * glide(end + 0.3, end + 1.3, t);
  return {
    key, events, fingering, loop, tags: s.tags, bridges: s.steps,
    lo: Math.max(21, Math.floor(lo0 - 2 - pad)), hi: Math.min(108, Math.ceil(hi0 + 2 + pad)),
    lift: (_h, t) => rise(t),
  };
}

/** Its sound, in step with the hand when both start together. */
export function playLive(sc: LiveScript) {
  audio.stopAll();
  audio.playNotes(sc.events.flatMap((e) => e.pitches.map((m) => ({ midi: m, startMs: e.beat * 1000, durMs: Math.max(80, e.beats * 1000) }))));
}

/** How long the example takes to play once (ms). */
export const liveMs = (sc: LiveScript) => Math.round((sc.loop - 0.8) * 1000);

