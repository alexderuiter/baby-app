-- Which blocks are on the home screen (Vandaag) of a baby's log, shared by everyone who logs for that baby.
-- home holds only explicit choices, like {"vitamin": false, "temp": true}; the app has the defaults.
-- Every caregiver of the log can set it. Safe to run more than once.

alter table public.spaces add column if not exists home jsonb not null default '{}'::jsonb;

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

revoke all on function public.set_home(uuid, jsonb) from public, anon;
grant execute on function public.set_home(uuid, jsonb) to authenticated;
