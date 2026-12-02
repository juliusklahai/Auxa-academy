import { describe, expect, it } from 'vitest';
import type { ScoreEvent } from '../core/types';
import { aloneFrom, isMasteryAttempt } from './alone';

const quarters = (n: number): ScoreEvent[] => Array.from({ length: n }, (_, i) => ({ pitches: [60 + (i % 5)], beat: i, beats: 1 }));

describe('aloneFrom', () => {
  it('hands over the last two bars of a long piece', () => {
    expect(aloneFrom(quarters(32))).toBe(24);
  });
  it('never more than the second half', () => {
    expect(aloneFrom(quarters(8))).toBe(4);
  });
  it('keeps at least two notes alone and skips tiny pieces', () => {
    expect(aloneFrom(quarters(4))).toBe(2);
    expect(aloneFrom(quarters(2))).toBe(-1);
  });
  it('respects 3/4 bars and skips rests', () => {
    const ev = quarters(24);
    ev[18] = { pitches: [], beat: 18, beats: 1 };
    expect(aloneFrom(ev, [3, 4])).toBe(19);
  });
});

describe('isMasteryAttempt', () => {
  it('is the attempt that can master', () => {
    expect(isMasteryAttempt(0, 1, 0)).toBe(false); // first try: the hands stay
    expect(isMasteryAttempt(0, 1, 1)).toBe(true);
    expect(isMasteryAttempt(1, 3, 4)).toBe(false);
    expect(isMasteryAttempt(2, 3, 4)).toBe(true);
  });
});
