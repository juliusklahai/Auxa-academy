-- Mobile money (Monime) pass prices. Monime has no price objects: the amount is sent with each checkout,
-- so the admin sets these in the Auxa portal (Account -> Admin -> Mobile money prices).
-- Amounts are in minor units of SLE (100 = SLE 1). A pass with no row, or not active, is not offered.
create table if not exists public.pass_prices (
  plan text primary key check (plan in ('pass_pro', 'pass_plus', 'pass_pro_year', 'pass_plus_year')),
  amount_minor integer not null check (amount_minor > 0),
  currency text not null default 'SLE',
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.pass_prices enable row level security;
-- prices are public (the app shows them before sign-in); only admins change them
drop policy if exists "pass prices: anyone reads" on public.pass_prices;
create policy "pass prices: anyone reads" on public.pass_prices for select using (true);
drop policy if exists "pass prices: admin writes" on public.pass_prices;
create policy "pass prices: admin writes" on public.pass_prices for all using (public.is_admin()) with check (public.is_admin());
-- starting prices (the admin can change them any time)
insert into public.pass_prices (plan, amount_minor) values
  ('pass_pro', 20000), ('pass_plus', 40000), ('pass_pro_year', 160000), ('pass_plus_year', 320000)
on conflict (plan) do nothing;
