import { describe, expect, it } from 'vitest';
import { LESSONS, lessonById } from '../src/curriculum/lessons';
import { pathOrder, reviewFor, stageExercises } from '../src/curriculum/stages';

describe('the same seven stages in every lesson', () => {
  it('sorts every exercise into exactly one stage', () => {
    for (const l of LESSONS) {
      const order = pathOrder(l, null);
      expect(order.length, l.id).toBe(l.exercises.length);
      expect(new Set(order).size, l.id).toBe(l.exercises.length);
    }
  });
  it('ends with a check, and pieces come before it', () => {
    const s = stageExercises(lessonById('L0-2')!);
    expect(s.check).toHaveLength(1);
    expect(s.check[0].backing).toBeFalsy();
    expect(s.piece.every((e) => e.backing)).toBe(true);
  });
  it('reviews something to play from the lesson before, and nothing in lesson one', () => {
    expect(reviewFor(lessonById('L0-0')!, lessonById, () => false)).toBeNull();
    const r = reviewFor(lessonById('L0-1')!, lessonById, () => false)!;
    expect(lessonById('L0-0')!.exercises).toContain(r);
    expect(r.backing).toBeFalsy();
  });
});
