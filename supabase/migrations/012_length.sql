-- Length: an entry of type 'length' (kind 'length') each time the baby is measured, in whole millimetres.
-- Safe to run more than once; adds one nullable column and widens the allowed values of type and kind.

alter table public.entries
  add column if not exists length_mm integer check (length_mm is null or length_mm between 250 and 1300);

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
  check (type in ('feed', 'diaper', 'vitamin', 'bath', 'weight', 'length', 'note', 'alcohol', 'cry'));

alter table public.entries add constraint entries_kind_check check (
  (type = 'feed'    and kind in ('session', 'left', 'right', 'bottle')) or
  (type = 'diaper'  and kind in ('wet', 'dirty', 'both')) or
  (type = 'vitamin' and kind in ('k', 'd')) or
  (type = 'bath'    and kind in ('bath', 'shower')) or
  (type = 'weight'  and kind = 'weight') or
  (type = 'length'  and kind = 'length') or
  (type = 'note'    and kind = 'day') or
  (type = 'alcohol' and kind in ('beer', 'wine', 'spirits')) or
  (type = 'cry'     and kind = 'cry')
);

-- Caregivers may correct a measurement afterwards.
grant update (length_mm) on public.entries to authenticated;
