import { describe, expect, it } from 'vitest';
import { AssessmentSession } from '../src/assessment/session';
import type { Exercise } from '../src/core/types';

const ex = (strict?: boolean): Exercise => ({
  id: 't', objective: '', clef: 'treble', mode: 'timed', tempo: 60, timeSig: [4, 4], skills: [], passScore: 80, maxConsecutiveMistakes: 3, requiredPasses: 1, inputs: ['midi'],
  events: [{ pitches: [60], beat: 0, beats: 1 }, { pitches: [60], beat: 1, beats: 1 }, { pitches: [62], beat: 2, beats: 1 }, { pitches: [64], beat: 3, beats: 1 }],
  strictTiming: strict,
} as unknown as Exercise);
const note = (midi: number, time: number) => ({ midi, time, source: 'midi' as const, confidence: 1 });

describe('relaxed timing (below pro)', () => {
  it('a late C still counts, and the next C counts for the next note', () => {
    const s = new AssessmentSession(ex(false)); s.begin(); s.listen();
    expect(s.input(note(60, 600)).kind).toBe('partial'); // 0.6 s late at 60 bpm: right note, a little late
    s.tick(900);
    expect(s.input(note(60, 1650)).kind).toBe('partial'); // second C, late too: still the second C
    expect(s.input(note(62, 2100)).kind).toBe('correct');
    const r = s.results();
    expect(r[0].status).toBe('partial'); expect(r[1].status).toBe('partial');
  });
  it('skipped notes never force a restart', () => {
    const s = new AssessmentSession(ex(false)); s.begin(); s.listen();
    for (let t = 0; t <= 5000; t += 40) s.tick(t);
    expect(s.state).not.toBe('RESTART');
  });
  it('pro timing keeps the tight window', () => {
    const s = new AssessmentSession(ex(true)); s.begin(); s.listen();
    expect(s.input(note(60, 600)).kind).not.toBe('partial'); // 0.6 s late is outside 0.35 s
  });
});
