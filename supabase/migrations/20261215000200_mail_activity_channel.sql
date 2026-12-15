-- Letters: let dialer_activities.channel hold 'mail', so a letter printed
-- from /crm/mail and marked mailed is logged as its own kind of touch
-- instead of a note. Until this is applied, /api/crm/mail falls back to a
-- note with the same text, so nothing depends on it.
--
-- NOT APPLIED. Changes one check constraint, no data and no new table.
-- The original constraint (scripts/supabase/dialer_tables.sql) was inline
-- and unnamed, so Postgres named it dialer_activities_channel_check. Before
-- applying, confirm that name and the values production allows today:
--   select conname, pg_get_constraintdef(oid) from pg_constraint
--   where conrelid = 'public.dialer_activities'::regclass and contype = 'c';
-- The new list is the old five plus the two channels the site already
-- writes (door_knock, flyer_left) plus mail, so no existing row can fail.
--
-- Rollback: re-create the constraint without 'mail' (after moving any
-- channel = 'mail' rows to 'note').
BEGIN;
ALTER TABLE public.dialer_activities DROP CONSTRAINT IF EXISTS dialer_activities_channel_check;
ALTER TABLE public.dialer_activities ADD CONSTRAINT dialer_activities_channel_check
  CHECK (channel IN ('call', 'text', 'voicemail', 'email', 'note', 'door_knock', 'flyer_left', 'mail'));
COMMIT;
