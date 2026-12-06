// Which plans can be bought right now: the server lists the ones whose prices are set (Stripe and Monime
// secrets), so the app never offers a plan that would fail. Unknown (offline, older server) = show all.
import { useSyncExternalStore } from 'react';
import { lifetimeOpen, PLANS, type PlanOption } from './config';
import { supabase } from './store';

let avail: Set<string> | null = null;
let asked = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

async function ask(fn: string): Promise<string[] | null> {
  try {
    const { data, error } = await (await supabase()).functions.invoke(fn, { body: { action: 'available' } });
    if (error || !Array.isArray((data as { plans?: unknown })?.plans)) return null;
    return (data as { plans: string[] }).plans;
  } catch { return null; }
}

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
    && (p.period !== 'life' || lifetimeOpen()) && (!a || a.has(p.id)));
}
