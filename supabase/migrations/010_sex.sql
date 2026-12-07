-- Baby's sex (girl/boy), so the app can draw the right growth curve (the Dutch charts differ per sex).
-- Every caregiver of the log can set it. Safe to run more than once.

alter table public.spaces add column if not exists sex text;
do $$ begin
  alter table public.spaces add constraint spaces_sex_check check (sex in ('girl', 'boy'));
exception when duplicate_object then null; end $$;

create or replace function public.set_sex(space uuid, sex text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(space) then raise exception 'Not a caregiver of this log'; end if;
  if set_sex.sex is not null and set_sex.sex not in ('girl', 'boy') then raise exception 'Invalid sex'; end if;
  update spaces s set sex = set_sex.sex where s.id = space;
end $$;

revoke all on function public.set_sex(uuid, text) from public;
grant execute on function public.set_sex(uuid, text) to authenticated;
