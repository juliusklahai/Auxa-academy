// The signature moment: on the attempt that can master a piece, the guide hands fade into light
// for the last bars and you play them alone.

import type { ScoreEvent } from '../core/types';

/** Index of the first event you play alone: the last two bars, but never more than the second half
 *  and never fewer than two notes. -1 when the piece is too short to hand over. */
export function aloneFrom(events: ScoreEvent[], timeSig: [number, number] = [4, 4]): number {
  const notes = events.map((e, i) => (e.pitches.length ? i : -1)).filter((i) => i >= 0);
  if (notes.length < 3) return -1;
  const last = events[notes[notes.length - 1]];
  const end = last.beat + last.beats;
  const bar = (timeSig[0] * 4) / timeSig[1];
  const fromBeat = end - 2 * bar;
  let k = notes.findIndex((i) => events[i].beat >= fromBeat - 1e-9);
  k = Math.max(k, Math.floor(notes.length / 2));
  k = Math.min(k, notes.length - 2);
  return notes[k];
}

/** True when you have tried the piece before and passing this attempt would master it (or it is already mastered). */
export const isMasteryAttempt = (passes: number, required: number, tries: number) => tries >= 1 && passes >= Math.max(0, required - 1);
