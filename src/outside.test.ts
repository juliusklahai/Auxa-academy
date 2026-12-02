import { describe, expect, it } from 'vitest';
import { daysBetween, reminderPlan, widgetText } from './outside';

const today = '2026-12-02';

describe('reminderPlan', () => {
  it('names the bar that tripped you yesterday', () => {
    const p = reminderPlan({ streak: 3, lastDay: '2026-12-01', trouble: { song: 'Amazing Grace', bar: 9, day: '2026-12-01' } }, today);
    expect(p[0]).toEqual({ day: today, title: 'Bar 9 of Amazing Grace', body: 'It tripped you yesterday. Three slow minutes today?' });
  });
  it('does not remind on the day you practiced, and ends after a week with one honest message', () => {
    const p = reminderPlan({ streak: 4, lastDay: today, next: 'Reading the treble staff' }, today);
    expect(p.map((r) => daysBetween(today, r.day))).toEqual([1, 2, 4, 6, 7]);
    expect(p[0].title).toBe('Day 5 is waiting');
    expect(p[0].body).toContain('Reading the treble staff');
    expect(p[p.length - 1].title).toBe("We'll stop for now");
  });
  it('stays quiet once the week is over', () => {
    expect(reminderPlan({ streak: 0, lastDay: '2026-11-20' }, today)).toEqual([]);
  });
  it('invites a newcomer twice, then stops', () => {
    expect(reminderPlan({ streak: 0, lastDay: '' }, today)).toHaveLength(2);
  });
  it('crosses month ends', () => {
    expect(reminderPlan({ streak: 1, lastDay: '2026-11-30' }, '2026-11-30')[0].day).toBe('2026-12-01');
  });
  it('keeps every line plain: no em dashes or exclamation marks', () => {
    const all = [...reminderPlan({ streak: 1, lastDay: today }, today), ...reminderPlan({ streak: 0, lastDay: '' }, today)];
    for (const r of all) expect(r.title + r.body).not.toMatch(/[—!]/);
  });
});

describe('widgetText', () => {
  it('shows the streak and a done line after practice', () => {
    expect(widgetText({ streak: 7, lastDay: today }, today)).toMatchObject({ number: '7', line: 'Done for today. Nice work.' });
  });
  it('drops a broken streak to zero', () => {
    expect(widgetText({ streak: 7, lastDay: '2026-11-28', next: 'Bass clef' }, today)).toMatchObject({ number: '0', line: 'Up next: Bass clef. Five minutes is enough.' });
  });
});
