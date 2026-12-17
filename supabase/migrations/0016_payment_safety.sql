-- 0016: payment safety and records (launch audit, 2026-12-17). Safe to run again.
--  1. webhook_events: every Stripe / Monime notification, once. A repeat is recognised and skipped.
--  2. audit_log: who changed roles, plans, prices and marketplace items, and when.
--  3. credit_pass(): a Monime pass is recorded and credited in one step (never paid-but-not-credited).
--  4. credit_market(): a marketplace purchase is recorded once; a refunded piece can be bought again.
--  5. Refunds: a refunded or disputed marketplace payment takes the piece away (refunded_at).
--  6. admin_set_role(): logged, and an admin can't remove their own admin role by mistake.

-- 1. webhook ledger (service role writes; admins read)
create table if not exists public.webhook_events (
  provider text not null check (provider in ('stripe', 'monime')),
  event_id text not null,
  type text,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error text,
  primary key (provider, event_id)
);
alter table public.webhook_events enable row level security;
revoke all on public.webhook_events from anon, authenticated;
grant select on public.webhook_events to authenticated;
drop policy if exists "webhooks: admins read" on public.webhook_events;
create policy "webhooks: admins read" on public.webhook_events for select to authenticated using (public.is_admin());

-- 2. audit log
create table if not exists public.audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor uuid,                -- the signed-in person, or null for the payment functions (service role)
  actor_email text,
  action text not null,
  target text,
  detail jsonb
);
create index if not exists audit_log_at on public.audit_log (at desc);
alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;
drop policy if exists "audit: admins read" on public.audit_log;
create policy "audit: admins read" on public.audit_log for select to authenticated using (public.is_admin());

create or replace function public.audit(p_action text, p_target text, p_detail jsonb default null) returns void
language sql security definer set search_path = public as $$
  insert into public.audit_log (actor, actor_email, action, target, detail)
  values (auth.uid(), (select email from public.profiles where id = auth.uid()), p_action, p_target, p_detail);
$$;
revoke all on function public.audit(text, text, jsonb) from public, anon, authenticated;

-- plan, role and payment fields on a profile: every change is logged, whoever made it
create or replace function public.audit_profile() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role or new.pro_until is distinct from old.pro_until or new.plus_until is distinct from old.plus_until
     or new.stripe_subscription_id is distinct from old.stripe_subscription_id or new.stripe_status is distinct from old.stripe_status then
    perform public.audit('profile.change', new.id::text, jsonb_strip_nulls(jsonb_build_object(
      'role', case when new.role is distinct from old.role then jsonb_build_array(old.role, new.role) end,
      'pro_until', case when new.pro_until is distinct from old.pro_until then jsonb_build_array(old.pro_until, new.pro_until) end,
      'plus_until', case when new.plus_until is distinct from old.plus_until then jsonb_build_array(old.plus_until, new.plus_until) end,
      'source', new.pro_source,
      'stripe_subscription', case when new.stripe_subscription_id is distinct from old.stripe_subscription_id then jsonb_build_array(old.stripe_subscription_id, new.stripe_subscription_id) end,
      'stripe_status', case when new.stripe_status is distinct from old.stripe_status then jsonb_build_array(old.stripe_status, new.stripe_status) end)));
  end if;
  return new;
end $$;
drop trigger if exists audit_profile on public.profiles;
create trigger audit_profile after update on public.profiles for each row execute function public.audit_profile();

-- prices and marketplace items
create or replace function public.audit_row() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.audit(tg_table_name || '.' || lower(tg_op), coalesce((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'id', (case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'plan'),
    case when tg_op = 'UPDATE' then jsonb_build_object('before', to_jsonb(old) - 'description', 'after', to_jsonb(new) - 'description')
         when tg_op = 'DELETE' then to_jsonb(old) - 'description' else to_jsonb(new) - 'description' end);
  return coalesce(new, old);
end $$;
drop trigger if exists audit_pass_prices on public.pass_prices;
create trigger audit_pass_prices after insert or update or delete on public.pass_prices for each row execute function public.audit_row();
drop trigger if exists audit_market_items on public.market_items;
create trigger audit_market_items after insert or update or delete on public.market_items for each row execute function public.audit_row();

-- 3. Monime pass: record and credit together (one transaction). Service role only.
create or replace function public.credit_pass(p_user uuid, p_external text, p_plan text, p_days int, p_tier text, p_amount bigint, p_currency text)
returns text language plpgsql security definer set search_path = public as $$
declare new_id bigint;
begin
  insert into public.payments (user_id, provider, external_id, plan, amount_minor, currency, days_added)
  values (p_user, 'monime', p_external, p_plan, p_amount, p_currency, p_days)
  on conflict (provider, external_id) do nothing
  returning id into new_id;
  if new_id is null then return 'already credited'; end if;
  perform public.extend_pro(p_user, p_days, 'monime', p_tier);
  return 'credited';
end $$;
revoke all on function public.credit_pass(uuid, text, text, int, text, bigint, text) from public, anon, authenticated;

-- 4 + 5. marketplace purchases: refunds, and buying again after a refund
alter table public.market_purchases add column if not exists refunded_at timestamptz;

create or replace function public.credit_market(p_user uuid, p_item uuid, p_provider text, p_external text, p_amount int, p_currency text)
returns text language plpgsql security definer set search_path = public as $$
declare cur public.market_purchases;
begin
  -- the same payment again: nothing to do (a refunded payment never comes back to life)
  if exists (select 1 from public.market_purchases where provider = p_provider and external_id = p_external) then return 'already credited'; end if;
  select * into cur from public.market_purchases where user_id = p_user and item_id = p_item;
  if found and cur.refunded_at is null then
    -- paid twice for something they already own (two devices at once): flag it so the admin can refund
    perform public.audit('market.paid_twice', p_user::text, jsonb_build_object('item', p_item, 'provider', p_provider, 'payment', p_external, 'amount', p_amount, 'currency', p_currency));
    return 'already owned';
  end if;
  if found then
    update public.market_purchases set provider = p_provider, external_id = p_external, amount_minor = p_amount, currency = p_currency, created_at = now(), refunded_at = null where id = cur.id;
  else
    insert into public.market_purchases (user_id, item_id, provider, external_id, amount_minor, currency) values (p_user, p_item, p_provider, p_external, p_amount, p_currency);
  end if;
  return 'credited';
exception when unique_violation then return 'already credited';
end $$;
revoke all on function public.credit_market(uuid, uuid, text, text, int, text) from public, anon, authenticated;

-- refunded pieces can't be downloaded any more
drop policy if exists "market: buyers read scores" on storage.objects;
create policy "market: buyers read scores" on storage.objects for select to authenticated using (
  bucket_id = 'market' and (
    public.is_admin() or exists (
      select 1 from public.market_purchases p join public.market_items i on i.id = p.item_id
      where p.user_id = auth.uid() and p.refunded_at is null and i.file_path = storage.objects.name
    )
  )
);

-- 6. roles: logged, and no accidental self-lockout
create or replace function public.admin_set_role(p_email text, p_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  if p_role not in ('user', 'admin', 'teacher') then raise exception 'unknown role'; end if;
  if lower(p_email) = (select email from public.profiles where id = auth.uid()) and p_role <> 'admin' then
    raise exception 'You can''t remove your own admin role. Ask another admin.';
  end if;
  update public.profiles set role = p_role where email = lower(p_email);
  perform public.audit('role.set', lower(p_email), jsonb_build_object('role', p_role));
end $$;
revoke all on function public.admin_set_role(text, text) from public, anon;
grant execute on function public.admin_set_role(text, text) to authenticated;

-- push sign-ups: keep the browser subscription small (stops someone filling the table with junk)
create or replace function public.register_push(p_kind text, p_token text, p_sub jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_kind not in ('fcm', 'web') or char_length(coalesce(p_token, '')) not between 20 and 1000 then return; end if;
  if p_sub is not null and pg_column_size(p_sub) > 2000 then return; end if;
  if p_kind = 'web' and p_token !~ '^https://' then return; end if;
  insert into public.push_devices (kind, token, sub, user_id) values (p_kind, p_token, p_sub, auth.uid())
  on conflict (token) do update set sub = excluded.sub, seen_at = now(), user_id = coalesce(excluded.user_id, push_devices.user_id);
end $$;
grant execute on function public.register_push(text, text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
