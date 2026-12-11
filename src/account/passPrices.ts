// Mobile money pass prices, set by the admin in the portal. Monime has no price ids: the checkout function
// reads these and sends the amount with each payment.
import { supabase } from './store';

export type PassPlan = 'pass_pro' | 'pass_plus' | 'pass_pro_year' | 'pass_plus_year';
export interface PassPrice { plan: PassPlan; amount_minor: number; active: boolean; updated_at?: string }
export const PASS_LABEL: Record<PassPlan, string> = {
  pass_pro: 'Pro, 1 month', pass_pro_year: 'Pro, 12 months', pass_plus: 'Plus, 1 month', pass_plus_year: 'Plus, 12 months',
};
export const PASS_ORDER: PassPlan[] = ['pass_pro', 'pass_pro_year', 'pass_plus', 'pass_plus_year'];

export async function listPassPrices(): Promise<PassPrice[]> {
  const { data, error } = await (await supabase()).from('pass_prices').select('plan, amount_minor, active, updated_at');
  if (error) throw error;
  return (data ?? []) as PassPrice[];
}

export async function savePassPrice(plan: PassPlan, sle: number, active: boolean) {
  const amount_minor = Math.round(sle * 100);
  if (!Number.isFinite(amount_minor) || amount_minor <= 0) throw new Error('Enter a price above zero.');
  const { error } = await (await supabase()).from('pass_prices').upsert({ plan, amount_minor, active, updated_at: new Date().toISOString() });
  if (error) throw error;
}
