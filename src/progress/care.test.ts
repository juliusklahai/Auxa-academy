import { describe, expect, it } from 'vitest';
import { memoryKV, ProgressStore } from './store';

const DAY = 86400000;
const now = Date.UTC(2026, 11, 2, 12);

describe('careLevel', () => {
  it('is off with no practice', () => {
    expect(new ProgressStore(memoryKV()).careLevel(now)).toBe(0);
  });
  it('grows with the streak and caps at 1', () => {
    const p = new ProgressStore(memoryKV());
    p.logPractice(60, now);
    expect(p.careLevel(now)).toBeCloseTo(0.4);
    for (let d = 1; d < 10; d++) p.logPractice(60, now - d * DAY);
    expect(p.careLevel(now)).toBe(1);
  });
  it('dims until you practise today, then goes out', () => {
    const p = new ProgressStore(memoryKV());
    p.logPractice(60, now - DAY);
    p.logPractice(60, now - 2 * DAY);
    expect(p.careLevel(now)).toBeCloseTo(0.25);
    expect(p.careLevel(now + 2 * DAY)).toBe(0);
  });
});
