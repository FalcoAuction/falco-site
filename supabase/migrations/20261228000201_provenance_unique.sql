-- STEP TWO. Apply only after dedupe_provenance (20261228000200) has walked the
-- whole table and measure_provenance_duplicates reports surplus_rows = 0 on
-- every slice. Applied earlier it fails with "could not create unique index"
-- and changes nothing; finish the walk and apply it again.
--
-- One row per observation: lead, field, value, source, confidence, metadata.
-- value and metadata are too wide for a btree key, so the index is on a 16
-- byte hash of the six columns (lead_field_provenance_key). Two different
-- observations sharing a hash would need an md5 collision.
--
-- This builds an index over the whole table in one statement. Writes to the
-- table wait while it builds (reads do not). Run it over a direct database
-- connection at a quiet hour, not through the API, whose timeout is shorter
-- than the limit set here.
--
-- Writers do not depend on this index: record_lead_field finds a repeat by
-- its columns. The index is the backstop for a plain insert or a race.
--
-- Re-runnable. Rollback:
--   drop index if exists public.lead_field_provenance_observation_key;

set statement_timeout = '120s';
set lock_timeout = '10s';

create unique index if not exists lead_field_provenance_observation_key
  on public.lead_field_provenance (public.lead_field_provenance_key(lead_id, field_name, value, source, confidence, metadata));

reset lock_timeout;
reset statement_timeout;
