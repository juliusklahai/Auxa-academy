-- Reporting People cards (Google Play user-generated content policy).
--  • Any signed-in learner can report another learner's card once, with a reason and an optional note.
--  • Reports are private: only admins read them. The reporter is never shown to the card's owner.
--  • Three different people reporting the same card hides it at once, until an admin looks at it.
--  • Admins see the list on the People page and hide, delete or dismiss.

create table if not exists public.card_reports (
  id bigserial primary key,
  card_id uuid not null references public.public_profiles(id) on delete cascade,
  reporter uuid not null default auth.uid() references auth.users(id) on delete cascade,
  reason text not null check (reason in ('photo', 'words', 'spam', 'impersonation', 'other')),
  note text check (note is null or char_length(note) <= 300),
  created_at timestamptz not null default now(),
  unique (card_id, reporter)
);
create index if not exists card_reports_card on public.card_reports (card_id, created_at desc);

alter table public.card_reports enable row level security;
drop policy if exists "report a card" on public.card_reports;
create policy "report a card" on public.card_reports for insert to authenticated
  with check (reporter = auth.uid() and card_id <> auth.uid());
drop policy if exists "admins read reports" on public.card_reports;
create policy "admins read reports" on public.card_reports for select to authenticated using (public.is_admin());
drop policy if exists "admins clear reports" on public.card_reports;
create policy "admins clear reports" on public.card_reports for delete to authenticated using (public.is_admin());

-- three reports from different people: the card is hidden straight away
create or replace function public.card_reports_autohide() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(distinct reporter) from public.card_reports where card_id = new.card_id) >= 3 then
    update public.public_profiles set visible = false where id = new.card_id and visible;
  end if;
  return new;
end $$;
revoke all on function public.card_reports_autohide() from public, anon, authenticated;
drop trigger if exists card_reports_autohide on public.card_reports;
create trigger card_reports_autohide after insert on public.card_reports for each row execute function public.card_reports_autohide();

-- admin decisions are kept in the audit log
create or replace function public.card_reports_audit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.audit('people.report_cleared', old.card_id::text, jsonb_build_object('reason', old.reason));
  return old;
end $$;
revoke all on function public.card_reports_audit() from public, anon, authenticated;
drop trigger if exists card_reports_audit on public.card_reports;
create trigger card_reports_audit after delete on public.card_reports for each row execute function public.card_reports_audit();

-- admins see hidden cards too, so they can review a reported card and show it again
drop policy if exists "admins see all cards" on public.public_profiles;
create policy "admins see all cards" on public.public_profiles for select to authenticated using (public.is_admin());
