// Which plans can be bought right now: the server lists the ones whose prices are set (Stripe secrets, and the
// mobile money prices the admin sets in the portal), so the app never offers a plan that would fail.
// Unknown (offline, older server) = show all.
import { useSyncExternalStore } from 'react';
import { lifetimeOpen, PLANS, withPassPrice, type PlanOption } from './config';
import { supabase } from './store';

let avail: Set<string> | null = null;
/** mobile money prices from the portal, in minor units of SLE */
let passPrices: Record<string, number> = {};
let asked = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

async function ask(fn: string): Promise<string[] | null> {
  try {
    const { data, error } = await (await supabase()).functions.invoke(fn, { body: { action: 'available' } });
    const d = data as { plans?: unknown; prices?: Record<string, number> } | null;
    if (error || !Array.isArray(d?.plans)) return null;
    if (d?.prices && typeof d.prices === 'object') passPrices = { ...passPrices, ...d.prices };
    return d.plans as string[];
  } catch { return null; }
}

/** after the admin changes a price: ask the server again */
export function refreshAvailable() { asked = false; avail = null; loadAvailable(); }

export function loadAvailable() {
  if (asked) return;
  asked = true;
  void Promise.all([ask('stripe-checkout'), ask('monime-checkout')]).then(([card, momo]) => {
    if (!card && !momo) return; // unknown: keep showing everything
    avail = new Set([...(card ?? PLANS.filter((p) => p.provider === 'stripe').map((p) => p.id)), ...(momo ?? PLANS.filter((p) => p.provider === 'monime').map((p) => p.id))]);
    emit();
  });
}

/** The plans to offer for a tier: set up on the server, and lifetime only while the offer runs. */
export function useOffers(): (tier: 'pro' | 'plus', providers: { monime: boolean }) => PlanOption[] {
  const a = useSyncExternalStore((cb) => { subs.add(cb); loadAvailable(); return () => subs.delete(cb); }, () => avail);
  return (tier, { monime }) => PLANS.filter((p) => p.tier === tier && (p.provider === 'stripe' || monime)
    && (p.period !== 'life' || lifetimeOpen()) && (!a || a.has(p.id))).map((p) => withPassPrice(p, passPrices));
}
