import { ProgressStore, memoryKV } from '../src/progress/store';
import { LESSONS, lessonById } from '../src/curriculum/lessons';
import type { AssessmentReport } from '../src/core/types';

const rep = (id: string, score: number, passed = score >= 80): AssessmentReport => ({
  exerciseId: id, score, grade: '', passed, components: [], correct: 0, partial: 0, wrong: 0, missed: 0, extra: 0,
  uncertainIgnored: 0, problemEvents: [], advice: [], hadThreeConsecutive: false,
});
// the first lesson with exercises that later lessons depend on, and the one after it
const L1 = lessonById('L0-0')!, L2 = lessonById('L0-1')!;

describe('Test 4 (progression): 80% mastery gate', () => {
  it('first lesson is open, the next is locked', () => {
    const p = new ProgressStore(memoryKV());
    expect(p.lessonUnlocked(L1, LESSONS)).toBe(true);
    expect(p.lessonUnlocked(L2, LESSONS)).toBe(false);
  });
  it('scores below 80 never unlock the next lesson', () => {
    const p = new ProgressStore(memoryKV());
    for (const e of L1.exercises) for (let i = 0; i < 5; i++) p.record(rep(e.id, 79.9, false));
    expect(p.lessonUnlocked(L2, LESSONS)).toBe(false);
  });
  it('foundational exercises need repeated passes', () => {
    const p = new ProgressStore(memoryKV());
    const NOW = Date.UTC(2027, 0, 1); // after the rebuild, so nothing carries over
    const L1 = lessonById('L0-1')!, L2 = lessonById('L0-2')!; // the alphabet lesson has a two-pass exercise
    const core = L1.exercises.filter((e) => !e.backing);
    const multi = core.find((e) => e.requiredPasses > 1)!;
    expect(multi).toBeTruthy();
    for (const e of core) for (let i = 0; i < (e === multi ? e.requiredPasses - 1 : e.requiredPasses); i++) p.record(rep(e.id, 90), NOW);
    expect(p.lessonUnlocked(L2, LESSONS)).toBe(false); // one pass short
    p.record(rep(multi.id, 85), NOW);
    expect(p.lessonUnlocked(L2, LESSONS)).toBe(false); // one play-along piece is part of mastery
    const piece = L1.exercises.find((e) => e.backing)!;
    for (let i = 0; i < piece.requiredPasses; i++) p.record(rep(piece.id, 88), NOW);
    expect(p.lessonUnlocked(L2, LESSONS)).toBe(true);
  });
});

describe('rebuilt foundations', () => {
  it('learners who finished the old lessons keep their place, new learners do the new exercises', () => {
    const L = lessonById('L0-1')!, next = lessonById('L0-2')!;
    const old = new ProgressStore(memoryKV());
    for (const id of L.carryFrom!) old.record(rep(id, 90), Date.UTC(2026, 5, 1));
    expect(old.lessonUnlocked(next, LESSONS)).toBe(true);
    const fresh = new ProgressStore(memoryKV());
    for (const id of L.carryFrom!) fresh.record(rep(id, 90), Date.UTC(2027, 0, 1));
    expect(fresh.lessonUnlocked(next, LESSONS)).toBe(false);
  });
});

describe('Test 10: progress persistence', () => {
  it('survives closing and reopening (same storage)', () => {
    const kv = memoryKV();
    const p1 = new ProgressStore(kv);
    p1.record(rep('L0-1-a', 92));
    p1.logPractice(300);
    const p2 = new ProgressStore(kv);
    expect(p2.ex('L0-1-a').best).toBe(92);
    expect(p2.ex('L0-1-a').passes).toBe(1);
    expect(p2.streak()).toBe(1);
  });
  it('recovers from corrupted storage', () => {
    const kv = memoryKV(); kv.setItem('maestro.progress.v1', '{oops');
    expect(new ProgressStore(kv).data.exercises).toEqual({});
  });
});

describe('Spaced repetition and competencies', () => {
  it('schedules review and resets interval after a failure', () => {
    const p = new ProgressStore(memoryKV());
    const now = Date.UTC(2026, 0, 1);
    p.record(rep('L0-1-a', 90), now);
    expect(p.ex('L0-1-a').reviewDue! - now).toBe(3 * 86400000);
    p.record(rep('L0-1-a', 50), now);
    expect(p.ex('L0-1-a').box).toBe(0);
    expect(p.dueReviews(now + 2 * 86400000)).toContain('L0-1-a');
  });
  it('keeps separate competency measures per skill', () => {
    const p = new ProgressStore(memoryKV());
    p.record(rep('L0-4-a', 60, false));
    p.record(rep('L1-3-a', 95));
    const c = p.competencies(LESSONS);
    expect(c.rhythm).toBe(60);
    expect(c.noteReadingBass).toBe(95);
  });
});
