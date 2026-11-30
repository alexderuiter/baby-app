-- Daily note: an entry of type 'note' (kind 'day') per day, stored at 12:00 of that day.
-- The text goes in note (now up to 1000 characters), tags like 'ziek' or 'mijlpaal' in tags.
-- Safe to run more than once; only widens what is allowed.

do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.entries'::regclass and contype = 'c'
      and (pg_get_constraintdef(oid) like '%kind%'
        or pg_get_constraintdef(oid) like '%''diaper''%'
        or pg_get_constraintdef(oid) like '%char_length(note)%')
  loop
    execute format('alter table public.entries drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.entries add constraint entries_type_check
  check (type in ('feed', 'diaper', 'vitamin', 'weight', 'note'));

alter table public.entries add constraint entries_kind_check check (
  (type = 'feed'    and kind in ('session', 'left', 'right', 'bottle')) or
  (type = 'diaper'  and kind in ('wet', 'dirty', 'both')) or
  (type = 'vitamin' and kind in ('k', 'd')) or
  (type = 'weight'  and kind = 'weight') or
  (type = 'note'    and kind = 'day')
);

alter table public.entries add constraint entries_note_check
  check (note is null or char_length(note) <= 1000);

-- Caregivers may change the text and tags afterwards (already allowed since 002, repeated to be sure).
grant update (note, tags) on public.entries to authenticated;
