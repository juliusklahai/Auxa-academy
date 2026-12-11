// Account and payments configuration, from build-time environment variables (.env, never secrets).
// With no Supabase URL the app runs exactly as before: local only, everything unlocked.
import type { Tier } from './gate';
const env = import.meta.env as Record<string, string | undefined>;
export const SUPABASE_URL = env.VITE_SUPABASE_URL ?? '';
export const SUPABASE_ANON_KEY = env.VITE_SUPABASE_ANON_KEY ?? '';
export const ACCOUNTS_ENABLED = !!(SUPABASE_URL && SUPABASE_ANON_KEY);

export type PlanId = 'pro' | 'plus' | 'pro_year' | 'plus_year' | 'plus_life' | 'pass_pro' | 'pass_plus' | 'pass_pro_year' | 'pass_plus_year';
export type Period = 'month' | 'year' | 'life';
export interface PlanOption {
  id: PlanId; tier: Exclude<Tier, 'free'>; provider: 'stripe' | 'monime'; period: Period;
  /** "Yearly", "1-month pass" */ title: string; /** "$59.99 / year" */ price: string; note: string;
  /** "$5.00 a month" for yearly plans */ perMonth?: string; /** "Save 44%" */ save?: string; trial?: boolean; best?: boolean;
}
const num = (label?: string) => { const m = (label ?? '').replace(/,/g, '').match(/\d+(\.\d+)?/); return m ? Number(m[0]) : NaN; };
const L = (k: string, fallback: string) => env[`VITE_PRICE_${k}_LABEL`] ?? fallback;
const money = (label: string, n: number) => (label.trim().startsWith('SLE') ? `SLE ${Math.round(n).toLocaleString('en-US')}` : `$${n.toFixed(2)}`);
const yearly = (monthLabel: string, yearLabel: string) => {
  const m = num(monthLabel), y = num(yearLabel);
  const ok = Number.isFinite(m) && Number.isFinite(y) && m > 0 && y > 0;
  return ok ? { perMonth: `${money(yearLabel, y / 12)} a month`, save: y < m * 12 ? `Save ${Math.round((1 - y / (m * 12)) * 100)}%` : undefined } : {};
};
/** The Plus for life offer ends on this day (a founding member offer). The server also needs its price set. */
export const LIFETIME_UNTIL = env.VITE_LIFETIME_UNTIL ?? '2027-01-31';
/** Plus for life is off unless VITE_LIFETIME=on (the server keeps supporting it, with STRIPE_PRICE_PLUS_LIFETIME). */
export const LIFETIME_ENABLED = env.VITE_LIFETIME === 'on';
export const lifetimeOpen = (now = Date.now(), enabled = LIFETIME_ENABLED) => enabled && now < new Date(`${LIFETIME_UNTIL}T23:59:59`).getTime();

const P = {
  pro: L('PRO', '$8.99 / month'), plus: L('PLUS', '$15.99 / month'),
  proYear: L('PRO_YEAR', '$59.99 / year'), plusYear: L('PLUS_YEAR', '$99.99 / year'), plusLife: L('PLUS_LIFE', '$199.99 once'),
  passPro: L('PASS_PRO', 'SLE 200'), passPlus: L('PASS_PLUS', 'SLE 400'),
  passProYear: L('PASS_PRO_YEAR', 'SLE 1,600'), passPlusYear: L('PASS_PLUS_YEAR', 'SLE 3,200'),
};
const CARD = 'Card. Renews until you cancel, any time.';
const MOMO = 'Orange Money, Afrimoney, bank or card. Never renews.';
/** Prices shown to people. Card prices live in Stripe; mobile money prices are set by the admin in the portal
 *  (the labels here are only a fallback until the server answers). */
export const PLANS: PlanOption[] = [
  { id: 'pro_year', tier: 'pro', provider: 'stripe', period: 'year', title: 'Yearly', price: P.proYear, note: CARD, trial: true, best: true, ...yearly(P.pro, P.proYear) },
  { id: 'pro', tier: 'pro', provider: 'stripe', period: 'month', title: 'Monthly', price: P.pro, note: CARD },
  { id: 'plus_year', tier: 'plus', provider: 'stripe', period: 'year', title: 'Yearly', price: P.plusYear, note: CARD, trial: true, best: true, ...yearly(P.plus, P.plusYear) },
  { id: 'plus', tier: 'plus', provider: 'stripe', period: 'month', title: 'Monthly', price: P.plus, note: CARD },
  { id: 'plus_life', tier: 'plus', provider: 'stripe', period: 'life', title: 'Lifetime', price: P.plusLife, note: `Card, one payment. Plus forever. Founding member offer until ${new Date(`${LIFETIME_UNTIL}T12:00:00`).toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' })}.` },
  { id: 'pass_pro_year', tier: 'pro', provider: 'monime', period: 'year', title: '12-month pass', price: P.passProYear, note: MOMO, ...yearly(P.passPro, P.passProYear) },
  { id: 'pass_pro', tier: 'pro', provider: 'monime', period: 'month', title: '1-month pass', price: P.passPro, note: MOMO },
  { id: 'pass_plus_year', tier: 'plus', provider: 'monime', period: 'year', title: '12-month pass', price: P.passPlusYear, note: MOMO, ...yearly(P.passPlus, P.passPlusYear) },
  { id: 'pass_plus', tier: 'plus', provider: 'monime', period: 'month', title: '1-month pass', price: P.passPlus, note: MOMO },
];
/** A mobile money pass with the price the admin set in the portal (minor units of SLE). The per-month
 *  and savings lines are worked out against the matching 1-month pass. */
export function withPassPrice(p: PlanOption, prices: Record<string, number>): PlanOption {
  if (p.provider !== 'monime' || !prices[p.id]) return p;
  const label = (minor: number) => `SLE ${(minor / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  const price = label(prices[p.id]);
  if (p.period !== 'year') return { ...p, price };
  const month = prices[p.id.replace('_year', '')];
  return { ...p, price, perMonth: undefined, save: undefined, ...(month ? yearly(label(month), price) : {}) };
}
export const TRIAL_DAYS = 7;
/** For lines like "Pro is $8.99 / month": the monthly card price of a tier. */
export const monthlyLabel = (tier: 'pro' | 'plus') => PLANS.find((p) => p.tier === tier && p.provider === 'stripe' && p.period === 'month')?.price ?? '';
export const MONIME_ENABLED = env.VITE_MONIME_ENABLED !== 'false';
