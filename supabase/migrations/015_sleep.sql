-- Sleep: an entry of type 'sleep' (kind 'sleep') per nap or night, from occurred_at to ended_at
-- (null while the baby is still asleep).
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
  check (type in ('feed', 'diaper', 'vitamin', 'bath', 'weight', 'length', 'temp', 'note', 'alcohol', 'cry', 'sleep'));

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
  (type = 'cry'     and kind = 'cry') or
  (type = 'sleep'   and kind = 'sleep')
);
