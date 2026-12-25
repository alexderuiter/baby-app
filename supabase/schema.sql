-- Baby log: schema for Supabase (run once in the SQL editor).
-- Complete for a new project. supabase/migrations/ holds upgrades for projects set up
-- with an earlier version; they are safe to run on top of this file too.
--
-- Sharing model:
--   * Everyone signs in with their email (Supabase Auth, magic link or 6-digit code).
--   * A "space" is one baby's shared log. Its caregivers are rows in `members`.
--   * Any caregiver can make an invite link (a random token that expires after 7 days).
--     Opening it and signing in adds you to the space via `accept_invite()`.
--   * Row-level security: you only see and change data of spaces you are a member of.
--
-- Upgrading from the first version (x-space-id header): that version only held test
-- data, so drop it first:  drop table if exists public.entries cascade;

-- ---------- tables ----------

create table if not exists public.spaces (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 60),
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  birth_date  date,
  birth_time  time,
  home        jsonb not null default '{}'::jsonb -- shown/hidden blocks on Vandaag, see js/home.js
);
alter table public.spaces add column if not exists birth_date date;
alter table public.spaces add column if not exists birth_time time;
alter table public.spaces add column if not exists home jsonb not null default '{}'::jsonb;

create table if not exists public.members (
  space_id     uuid not null references public.spaces (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  role         text not null default 'caregiver' check (role in ('owner', 'caregiver')),
  joined_at    timestamptz not null default now(),
  primary key (space_id, user_id)
);
create index if not exists members_user_idx on public.members (user_id);

create table if not exists public.invites (
  token       text primary key check (char_length(token) >= 16),
  space_id    uuid not null references public.spaces (id) on delete cascade,
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '7 days',
  revoked_at  timestamptz
);
create index if not exists invites_space_idx on public.invites (space_id);

create table if not exists public.entries (
  id              uuid primary key default gen_random_uuid(),
  space_id        uuid not null references public.spaces (id) on delete cascade,
  type            text not null check (type in ('feed', 'diaper', 'vitamin', 'bath', 'weight', 'length', 'temp', 'note', 'alcohol', 'cry', 'sleep')),
  kind            text not null check (
                    -- 'session' = a feeding session (left/right/bottle are older single entries)
                    (type = 'feed'   and kind in ('session', 'left', 'right', 'bottle')) or
                    (type = 'diaper' and kind in ('wet', 'dirty', 'both')) or
                    -- daily vitamin drops, one entry per day given
                    (type = 'vitamin' and kind in ('k', 'd')) or
                    -- each time the baby was weighed, weight in weight_g
                    (type = 'weight'  and kind = 'weight') or
                    -- each time the baby was measured, length in length_mm
                    (type = 'length'  and kind = 'length') or
                    -- body temperature in temp_c; kind = where it was measured
                    (type = 'temp'    and kind in ('rectal', 'ear', 'armpit', 'forehead', 'mouth')) or
                    -- daily note (one per day, at 12:00), text in note, tags in tags
                    (type = 'note'    and kind = 'day') or
                    -- bath or shower, one per day each
                    (type = 'bath'    and kind in ('bath', 'shower')) or
                    -- one standard glass of alcohol drunk by the breastfeeding mother
                    (type = 'alcohol' and kind in ('beer', 'wine', 'spirits')) or
                    -- a crying spell, occurred_at to ended_at; signs and what helped in tags
                    (type = 'cry'     and kind = 'cry') or
                    -- a nap or night, occurred_at to ended_at
                    (type = 'sleep'   and kind = 'sleep')
                  ),
  amount_ml       integer check (amount_ml is null or (amount_ml > 0 and amount_ml < 1000)),
  note            text check (note is null or char_length(note) <= 1000),
  -- Feeding sessions, crying spells and sleep: run from occurred_at to ended_at (null while still running).
  ended_at         timestamptz,
  left_sec         integer check (left_sec  is null or left_sec  between 0 and 36000),
  right_sec        integer check (right_sec is null or right_sec between 0 and 36000),
  timer_side       text    check (timer_side is null or timer_side in ('left', 'right')),
  timer_started_at timestamptz,
  tags             text[]  not null default '{}',
  -- Weighings: whole grams.
  weight_g         integer check (weight_g is null or weight_g between 300 and 30000),
  -- Length measurements: whole millimetres.
  length_mm        integer check (length_mm is null or length_mm between 250 and 1300),
  -- Body temperature: degrees Celsius, one decimal.
  temp_c           numeric(3, 1) check (temp_c is null or temp_c between 30 and 45),
  -- Superluier: it went wrong once more during the diaper change (just for fun).
  super_diaper     boolean not null default false,
  -- Who logged it: the account, plus their name at that moment (kept if they leave).
  created_by_user uuid default auth.uid() references auth.users (id) on delete set null,
  created_by      text check (created_by is null or char_length(created_by) <= 40),
  occurred_at     timestamptz not null default now(),
  created_at      timestamptz not null default now()
);
create index if not exists entries_space_time_idx
  on public.entries (space_id, occurred_at desc);

-- ---------- helpers (security definer so policies don't recurse) ----------

create or replace function public.is_member(s uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where space_id = s and user_id = auth.uid())
$$;

create or replace function public.is_owner(s uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where space_id = s and user_id = auth.uid() and role = 'owner')
$$;

-- Create a space and become its owner in one step.
create or replace function public.create_space(baby_name text, my_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into spaces (name, created_by) values (trim(baby_name), auth.uid()) returning id into new_id;
  insert into members (space_id, user_id, display_name, role)
    values (new_id, auth.uid(), trim(my_name), 'owner');
  return new_id;
end $$;

-- Set the baby's birth date (and optional time). Any caregiver may.
create or replace function public.set_birth(space uuid, birth_date date, birth_time time) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(space) then raise exception 'Not a caregiver of this log'; end if;
  if birth_date is not null and (birth_date > current_date + 1 or birth_date < date '1990-01-01') then
    raise exception 'Invalid birth date';
  end if;
  update spaces s set birth_date = set_birth.birth_date,
                      birth_time = case when set_birth.birth_date is null then null else set_birth.birth_time end
  where s.id = space;
end $$;

-- Merges the given choices into the stored ones, so two caregivers changing different blocks don't undo each other.
create or replace function public.set_home(space uuid, choices jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare result jsonb;
begin
  if not public.is_member(space) then raise exception 'Not a caregiver of this log'; end if;
  if choices is null or jsonb_typeof(choices) <> 'object' or length(choices::text) > 1000
     or exists (select 1 from jsonb_each(choices) c where jsonb_typeof(c.value) <> 'boolean') then
    raise exception 'Invalid home screen choices';
  end if;
  update spaces s set home = s.home || choices where s.id = space and length((s.home || choices)::text) <= 2000
  returning s.home into result;
  if result is null then raise exception 'Invalid home screen choices'; end if;
  return result;
end $$;

-- What an invite link points to, so the join screen can say "Alex invited you to Mila's log".
-- Callable before signing in; only works if you have the token.
drop function if exists public.invite_preview(text);
create function public.invite_preview(invite_token text)
returns table (space_id uuid, space_name text, invited_by text, expires_at timestamptz, usable boolean)
language sql stable security definer set search_path = public as $$
  select s.id, s.name,
         (select m.display_name from members m where m.space_id = i.space_id and m.user_id = i.created_by),
         i.expires_at,
         i.revoked_at is null and i.expires_at > now()
  from invites i join spaces s on s.id = i.space_id
  where i.token = invite_token
$$;

-- Join the space an invite link points to. Safe to call twice.
create or replace function public.accept_invite(invite_token text, my_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare inv invites;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into inv from invites where token = invite_token;
  if not found then raise exception 'This invite link is not valid'; end if;
  if exists (select 1 from members where space_id = inv.space_id and user_id = auth.uid()) then
    return inv.space_id;
  end if;
  if inv.revoked_at is not null or inv.expires_at <= now() then
    raise exception 'This invite link has expired. Ask for a new one.';
  end if;
  insert into members (space_id, user_id, display_name)
    values (inv.space_id, auth.uid(), trim(my_name));
  return inv.space_id;
end $$;

revoke all on function public.create_space(text, text) from public, anon;
revoke all on function public.accept_invite(text, text) from public, anon;
grant execute on function public.create_space(text, text)  to authenticated;
grant execute on function public.accept_invite(text, text) to authenticated;
grant execute on function public.invite_preview(text)      to anon, authenticated;
revoke all on function public.set_birth(uuid, date, time) from public;
grant execute on function public.set_birth(uuid, date, time) to authenticated;
revoke all on function public.set_home(uuid, jsonb) from public, anon;
grant execute on function public.set_home(uuid, jsonb) to authenticated;

-- ---------- row-level security ----------

alter table public.spaces  enable row level security;
alter table public.members enable row level security;
alter table public.invites enable row level security;
alter table public.entries enable row level security;

-- Column-level limits on top of RLS: you can rename yourself but not change your role,
-- make or revoke an invite but not choose its expiry, and not move an entry to another space or author.
revoke update on public.members from anon, authenticated;
grant  update (display_name) on public.members to authenticated;
revoke update on public.invites from anon, authenticated;
grant  update (revoked_at) on public.invites to authenticated;
revoke insert on public.invites from anon, authenticated;
grant  insert (token, space_id) on public.invites to authenticated;
revoke update on public.entries from anon, authenticated;
grant  update (kind, amount_ml, note, occurred_at, ended_at, left_sec, right_sec,
                timer_side, timer_started_at, tags, weight_g, length_mm, temp_c, super_diaper) on public.entries to authenticated;

do $$
declare p record;
begin
  for p in select policyname, tablename from pg_policies
           where schemaname = 'public' and tablename in ('spaces', 'members', 'invites', 'entries')
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

-- spaces: members see it, the owner can rename or delete it. Created via create_space().
create policy "members read space" on public.spaces
  for select to authenticated using (public.is_member(id));
create policy "owner renames space" on public.spaces
  for update to authenticated using (public.is_owner(id)) with check (public.is_owner(id));
create policy "owner deletes space" on public.spaces
  for delete to authenticated using (public.is_owner(id));

-- members: see your fellow caregivers, rename yourself, leave, or (owner) remove someone.
-- Added via create_space() / accept_invite(). The owner can't be removed this way.
create policy "members read members" on public.members
  for select to authenticated using (public.is_member(space_id));
create policy "rename yourself" on public.members
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "leave or remove caregiver" on public.members
  for delete to authenticated
  using (role <> 'owner' and (user_id = auth.uid() or public.is_owner(space_id)));

-- invites: any caregiver can make one and cancel open ones.
create policy "members read invites" on public.invites
  for select to authenticated using (public.is_member(space_id));
create policy "members create invites" on public.invites
  for insert to authenticated
  with check (public.is_member(space_id) and created_by = auth.uid());
create policy "members revoke invites" on public.invites
  for update to authenticated
  using (public.is_member(space_id)) with check (public.is_member(space_id));

-- entries: every caregiver in the space can read, add, fix and delete.
-- New entries are stamped with your account (or none, when restoring someone else's via Undo).
create policy "members read entries" on public.entries
  for select to authenticated using (public.is_member(space_id));
create policy "members add entries" on public.entries
  for insert to authenticated
  with check (public.is_member(space_id) and (created_by_user is null or created_by_user = auth.uid()));
create policy "members edit entries" on public.entries
  for update to authenticated
  using (public.is_member(space_id)) with check (public.is_member(space_id));
create policy "members delete entries" on public.entries
  for delete to authenticated using (public.is_member(space_id));

-- ---------- live updates ----------
-- Realtime "postgres_changes" respects the policies above.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'entries')
  then
    alter publication supabase_realtime add table public.entries;
  end if;
end $$;
