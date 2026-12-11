import { describe, expect, it } from 'vitest';
import { lifetimeOpen, PLANS } from './config';

const plan = (id: string) => PLANS.find((p) => p.id === id)!;

describe('plans', () => {
  it('works out yearly savings and the monthly equivalent from the labels', () => {
    expect(plan('pro_year')).toMatchObject({ save: 'Save 44%', perMonth: '$5.00 a month', trial: true });
    expect(plan('plus_year')).toMatchObject({ save: 'Save 48%', perMonth: '$8.33 a month', trial: true });
    expect(plan('pass_pro_year')).toMatchObject({ save: 'Save 33%', perMonth: 'SLE 133 a month' });
  });
  it('keeps lifetime off unless switched on, and only on Plus while the offer runs', () => {
    expect(PLANS.filter((p) => p.period === 'life').map((p) => p.tier)).toEqual(['plus']);
    expect(lifetimeOpen(Date.UTC(2027, 0, 15))).toBe(false);
    expect(lifetimeOpen(Date.UTC(2027, 0, 15), true)).toBe(true);
    expect(lifetimeOpen(Date.UTC(2027, 1, 2), true)).toBe(false);
  });
});

describe('mobile money prices from the portal', () => {
  it('shows the admin price and works out the yearly saving from it', async () => {
    const { PLANS, withPassPrice } = await import('./config');
    const year = withPassPrice(PLANS.find((p) => p.id === 'pass_pro_year')!, { pass_pro: 25000, pass_pro_year: 200000 });
    expect(year.price).toBe('SLE 2,000');
    expect(year.save).toBe('Save 33%');
    expect(withPassPrice(PLANS.find((p) => p.id === 'pro')!, { pro: 1 }).price).toBe(PLANS.find((p) => p.id === 'pro')!.price);
  });
});
