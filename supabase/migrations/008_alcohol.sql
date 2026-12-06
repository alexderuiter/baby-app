-- Alcohol and breastfeeding: an entry of type 'alcohol' per standard glass the mother drank
-- (kind 'beer', 'wine' or 'spirits'). The app counts down to when it's probably out of the milk.
-- Also allows 'bath' (from 007), so it doesn't matter which of the two you run first.
-- Safe to run more than once; only widens the allowed values of type and kind.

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
  check (type in ('feed', 'diaper', 'vitamin', 'bath', 'weight', 'note', 'alcohol'));

alter table public.entries add constraint entries_kind_check check (
  (type = 'feed'    and kind in ('session', 'left', 'right', 'bottle')) or
  (type = 'diaper'  and kind in ('wet', 'dirty', 'both')) or
  (type = 'vitamin' and kind in ('k', 'd')) or
  (type = 'bath'    and kind in ('bath', 'shower')) or
  (type = 'weight'  and kind = 'weight') or
  (type = 'note'    and kind = 'day') or
  (type = 'alcohol' and kind in ('beer', 'wine', 'spirits'))
);
