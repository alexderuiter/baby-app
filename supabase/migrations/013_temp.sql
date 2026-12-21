-- Body temperature: an entry of type 'temp' each time the baby's temperature is taken, in °C with one
-- decimal (temp_c). kind says where it was measured: rectal (anaal), ear, armpit, forehead or mouth.
-- Safe to run more than once; adds one nullable column and widens the allowed values of type and kind.

alter table public.entries
  add column if not exists temp_c numeric(3, 1) check (temp_c is null or temp_c between 30 and 45);

do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.entries'::regclass and contype = 'c'
      and (pg_get_constraintdef(oid) like '%kind%' or pg_get_constraintdef(oid) like '%''diaper''%')
  loop
    execute format('alter table public.entries drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.entries add constraint entries_type_check
  check (type in ('feed', 'diaper', 'vitamin', 'bath', 'weight', 'length', 'temp', 'note', 'alcohol', 'cry'));

alter table public.entries add constraint entries_kind_check check (
  (type = 'feed'    and kind in ('session', 'left', 'right', 'bottle')) or
  (type = 'diaper'  and kind in ('wet', 'dirty', 'both')) or
  (type = 'vitamin' and kind in ('k', 'd')) or
  (type = 'bath'    and kind in ('bath', 'shower')) or
  (type = 'weight'  and kind = 'weight') or
  (type = 'length'  and kind = 'length') or
  (type = 'temp'    and kind in ('rectal', 'ear', 'armpit', 'forehead', 'mouth')) or
  (type = 'note'    and kind = 'day') or
  (type = 'alcohol' and kind in ('beer', 'wine', 'spirits')) or
  (type = 'cry'     and kind = 'cry')
);

-- Caregivers may correct a reading afterwards (and where it was measured).
grant update (temp_c, kind) on public.entries to authenticated;
