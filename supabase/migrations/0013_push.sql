-- 0013: instant push. Phones (Firebase) and browsers (Web Push) register here, and every news post
-- is pushed to all of them the moment it is published. Safe to run again.

-- the devices that asked for news. Nobody can read this table from the app: it is only written
-- through register_push() and read by the push-send function (service role).
create table if not exists public.push_devices (
  id bigserial primary key,
  kind text not null check (kind in ('fcm', 'web')),
  token text not null unique,            -- Firebase token, or the browser's push endpoint
  sub jsonb,                             -- browser subscription keys (web only)
  user_id uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
alter table public.push_devices enable row level security;
revoke all on public.push_devices from anon, authenticated;

create or replace function public.register_push(p_kind text, p_token text, p_sub jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_kind not in ('fcm', 'web') or char_length(coalesce(p_token, '')) not between 20 and 1000 then return; end if;
  insert into public.push_devices (kind, token, sub, user_id) values (p_kind, p_token, p_sub, auth.uid())
  on conflict (token) do update set sub = excluded.sub, seen_at = now(), user_id = coalesce(excluded.user_id, push_devices.user_id);
end $$;
create or replace function public.unregister_push(p_token text)
returns void language sql security definer set search_path = public as $$
  delete from public.push_devices where token = p_token;
$$;
grant execute on function public.register_push(text, text, jsonb) to anon, authenticated;
grant execute on function public.unregister_push(text) to anon, authenticated;

-- private settings for push-send: the browser push keys (made by the function on first use) and the
-- secret the database uses to call it. Service role only.
create table if not exists public.push_config (
  id int primary key default 1 check (id = 1),
  vapid_public text,
  vapid_private text,
  trigger_secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;
insert into public.push_config (id) values (1) on conflict (id) do nothing;

-- the moment a news post is published, call push-send (pg_net does it in the background)
create extension if not exists pg_net with schema extensions;
create or replace function public.push_news() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare s text;
begin
  if not new.published then return new; end if;
  if tg_op = 'UPDATE' and old.published then return new; end if;
  select trigger_secret into s from public.push_config where id = 1;
  perform net.http_post(
    url := 'https://doanokaruapkzzskwiuj.supabase.co/functions/v1/push-send',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', s),
    body := jsonb_build_object('id', new.id, 'title', new.title, 'body', new.body)
  );
  return new;
end $$;
drop trigger if exists push_news on public.announcements;
create trigger push_news after insert or update of published on public.announcements
  for each row execute function public.push_news();

notify pgrst, 'reload schema';
