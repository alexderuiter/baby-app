-- Superluier: mark a diaper change where the baby peed or pooped again while being changed.
-- Just for fun; shows up as a label in the log. Safe to run more than once.
alter table public.entries add column if not exists super_diaper boolean not null default false;

-- Updates on entries are limited per column (see schema.sql), so allow this one too.
grant update (super_diaper) on public.entries to authenticated;
