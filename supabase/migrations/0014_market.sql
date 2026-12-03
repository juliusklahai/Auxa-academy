-- 0014: the marketplace. Admins upload MusicXML and price it; anyone signed in can buy a piece once,
-- by card (Stripe) or mobile money (Monime), separately from Pro and Plus. Safe to run again.

-- what is for sale
create table if not exists public.market_items (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 160),
  composer text not null default '',
  arranger text not null default '',
  level text not null default 'Intermediate' check (level in ('Beginner', 'Intermediate', 'Advanced')),
  instrument text not null default 'Piano',
  description text not null default '' check (char_length(description) <= 1000),
  rights text not null default '' check (char_length(rights) <= 300),  -- e.g. "Arrangement by Auxa", "Public domain"
  bars int not null default 0,
  preview_bars int not null default 8 check (preview_bars between 0 and 64),
  price_usd_cents int not null check (price_usd_cents between 50 and 100000),  -- card
  price_sle_minor int not null check (price_sle_minor between 100 and 100000000), -- mobile money (100 = SLE 1)
  file_path text not null,               -- the full score, in the private "market" bucket
  preview_path text,                     -- the first bars, in the public "market-public" bucket
  cover_path text,                       -- optional cover image, public
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.market_items enable row level security;
drop policy if exists "market: read published" on public.market_items;
create policy "market: read published" on public.market_items for select using (published or public.is_admin());
drop policy if exists "market: admin writes" on public.market_items;
create policy "market: admin writes" on public.market_items for all using (public.is_admin()) with check (public.is_admin());
grant select on public.market_items to anon, authenticated;
grant insert, update, delete on public.market_items to authenticated;

-- who owns what. Written by the payment functions (service role) or an admin gift.
create table if not exists public.market_purchases (
  id bigserial primary key,
  user_id uuid not null references auth.users on delete cascade,
  item_id uuid not null references public.market_items on delete restrict,
  provider text not null check (provider in ('stripe', 'monime', 'gift', 'play', 'apple')),
  external_id text,
  amount_minor int,
  currency text,
  created_at timestamptz not null default now(),
  unique (user_id, item_id),
  unique (provider, external_id)
);
alter table public.market_purchases enable row level security;
drop policy if exists "market: read own purchases" on public.market_purchases;
create policy "market: read own purchases" on public.market_purchases for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists "market: admin gifts" on public.market_purchases;
create policy "market: admin gifts" on public.market_purchases for insert with check (public.is_admin() and provider = 'gift');
grant select, insert on public.market_purchases to authenticated;
grant usage on sequence public.market_purchases_id_seq to authenticated;

-- sales for the admin page, with the buyer's email
create or replace function public.market_sales()
returns table (id bigint, created_at timestamptz, title text, email text, provider text, amount_minor int, currency text)
language sql stable security definer set search_path = public as $$
  select p.id, p.created_at, i.title, pr.email, p.provider, p.amount_minor, p.currency
  from public.market_purchases p
  join public.market_items i on i.id = p.item_id
  left join public.profiles pr on pr.id = p.user_id
  where public.is_admin()
  order by p.created_at desc limit 500;
$$;
grant execute on function public.market_sales() to authenticated;

-- storage: full scores are private (only buyers and admins can read them); previews and covers are public
insert into storage.buckets (id, name, public) values ('market', 'market', false) on conflict (id) do update set public = false;
insert into storage.buckets (id, name, public) values ('market-public', 'market-public', true) on conflict (id) do update set public = true;

drop policy if exists "market: buyers read scores" on storage.objects;
create policy "market: buyers read scores" on storage.objects for select to authenticated using (
  bucket_id = 'market' and (
    public.is_admin() or exists (
      select 1 from public.market_purchases p join public.market_items i on i.id = p.item_id
      where p.user_id = auth.uid() and i.file_path = storage.objects.name
    )
  )
);
drop policy if exists "market: admin writes scores" on storage.objects;
create policy "market: admin writes scores" on storage.objects for all to authenticated
  using (bucket_id in ('market', 'market-public') and public.is_admin())
  with check (bucket_id in ('market', 'market-public') and public.is_admin());
drop policy if exists "market: anyone reads previews" on storage.objects;
create policy "market: anyone reads previews" on storage.objects for select using (bucket_id = 'market-public');

notify pgrst, 'reload schema';
