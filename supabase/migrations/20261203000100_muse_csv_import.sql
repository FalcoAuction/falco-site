-- Source evidence is separate from operator notes and outreach state.
CREATE TABLE public.muse_import_files (
  file_hash text PRIMARY KEY CHECK (file_hash ~ '^[0-9a-f]{64}$'),
  filename text NOT NULL,
  original_csv text NOT NULL,
  row_count integer NOT NULL CHECK (row_count > 0),
  parser_version integer NOT NULL DEFAULT 1,
  imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.muse_assets (
  asset_key text PRIMARY KEY,
  staging_id uuid NOT NULL UNIQUE REFERENCES public.homeowner_requests_staging(id),
  latest_seen date NOT NULL
);
CREATE TABLE public.muse_asset_aliases (
  alias_key text PRIMARY KEY,
  asset_key text NOT NULL REFERENCES public.muse_assets(asset_key)
);
CREATE TABLE public.muse_observations (
  file_hash text NOT NULL REFERENCES public.muse_import_files(file_hash),
  row_number integer NOT NULL CHECK (row_number > 0),
  asset_key text REFERENCES public.muse_assets(asset_key),
  contact_id uuid REFERENCES public.outreach_contacts(id),
  observed_on date NOT NULL,
  source_row jsonb NOT NULL,
  issues jsonb NOT NULL,
  disposition text NOT NULL,
  PRIMARY KEY (file_hash, row_number)
);
CREATE INDEX muse_observations_asset_date ON public.muse_observations(asset_key, observed_on DESC);
ALTER TABLE public.muse_import_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.muse_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.muse_asset_aliases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.muse_observations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.muse_import_files, public.muse_assets, public.muse_asset_aliases, public.muse_observations FROM anon, authenticated;
GRANT SELECT ON public.muse_import_files, public.muse_assets, public.muse_asset_aliases, public.muse_observations TO service_role;

CREATE FUNCTION public.import_muse_batch(p_files jsonb, p_commit boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
<<muse>>
DECLARE
  f jsonb; r jsonb; src jsonb; issues jsonb; projection jsonb;
  cid uuid; sid uuid; candidates uuid[]; matched text[]; akey text;
  email_key text; phone_key text; org_key text; person_key text;
  contact_row public.outreach_contacts%ROWTYPE;
  disposition text; file_report jsonb; reports jsonb := '[]';
  inserted_contacts integer := 0; linked_contacts integer := 0; held_contacts integer := 0;
  inserted_assets integer := 0; observations integer := 0; skipped_files integer := 0;
  held_assets integer := 0; file_count integer := 0; report jsonb;
BEGIN
  IF jsonb_typeof(p_files) <> 'array' OR jsonb_array_length(p_files) = 0 THEN
    RAISE EXCEPTION 'Expected a nonempty file array';
  END IF;
  -- All writers of this importer serialize; the table lock also protects against generic imports.
  PERFORM pg_advisory_xact_lock(736782641);
  LOCK TABLE public.outreach_contacts IN SHARE ROW EXCLUSIVE MODE;
  BEGIN
    -- Normalize once per batch, not once per contact for every source observation.
    CREATE TEMP TABLE muse_contact_match ON COMMIT DROP AS
      SELECT id, lower(btrim(email)) AS email_key,
        right(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), 10) AS phone_key,
        regexp_replace(lower(coalesce(org_name, '')), '[^a-z0-9]', '', 'g') AS org_key,
        regexp_replace(lower(coalesce(person_name, '')), '[^a-z0-9]', '', 'g') AS person_key
      FROM public.outreach_contacts;
    CREATE INDEX ON muse_contact_match(email_key);
    CREATE INDEX ON muse_contact_match(phone_key);
    CREATE INDEX ON muse_contact_match(org_key, person_key);
    CREATE TEMP TABLE muse_existing_urls ON COMMIT DROP AS
      SELECT DISTINCT source_url FROM public.homeowner_requests_staging WHERE source_url IS NOT NULL;
    CREATE INDEX ON muse_existing_urls(source_url);
    FOR f IN SELECT value FROM jsonb_array_elements(p_files)
             ORDER BY (SELECT max(x->>'observed_on') FROM jsonb_array_elements(value->'rows') x) DESC
    LOOP
      IF encode(sha256(convert_to(f->>'original_csv', 'UTF8')), 'hex') IS DISTINCT FROM f->>'hash'
         OR jsonb_typeof(f->'rows') <> 'array' OR jsonb_array_length(f->'rows') = 0 THEN
        RAISE EXCEPTION 'Invalid file integrity or rows';
      END IF;
      IF EXISTS (SELECT 1 FROM public.muse_import_files WHERE file_hash = f->>'hash') THEN
        skipped_files := skipped_files + 1;
        reports := reports || jsonb_build_array(jsonb_build_object('filename', f->>'filename', 'status', 'already_imported'));
        CONTINUE;
      END IF;
      INSERT INTO public.muse_import_files(file_hash, filename, original_csv, row_count)
      VALUES (f->>'hash', f->>'filename', f->>'original_csv', jsonb_array_length(f->'rows'));
      file_count := file_count + 1;
      FOR r IN SELECT value FROM jsonb_array_elements(f->'rows') ORDER BY value->>'observed_on' DESC, (value->>'number')::integer
      LOOP
        src := r->'row'; issues := r->'issues'; cid := NULL; sid := NULL; akey := NULL;
        disposition := 'research';
        IF r->>'url' IS NULL OR jsonb_array_length(r->'aliases') < 1 OR r->>'observed_on' IS NULL THEN
          RAISE EXCEPTION 'Missing listing identity/date';
        END IF;
        email_key := lower(nullif(btrim(r->>'email'), ''));
        phone_key := regexp_replace(coalesce(r->>'phone', ''), '[^0-9]', '', 'g');
        phone_key := CASE WHEN length(phone_key) = 11 AND left(phone_key, 1) = '1' THEN substr(phone_key, 2) ELSE phone_key END;
        org_key := regexp_replace(lower(coalesce(r->>'org', '')), '[^a-z0-9]', '', 'g');
        person_key := regexp_replace(lower(coalesce(r->>'person', '')), '[^a-z0-9]', '', 'g');
        SELECT array_agg(c.id) INTO candidates FROM pg_temp.muse_contact_match c
        WHERE (muse.email_key IS NOT NULL AND c.email_key = muse.email_key)
           OR (muse.phone_key <> '' AND c.phone_key = muse.phone_key)
           OR (muse.org_key <> '' AND c.org_key = muse.org_key AND c.person_key = muse.person_key);
        IF cardinality(candidates) = 1 THEN
          SELECT * INTO contact_row FROM public.outreach_contacts WHERE id = candidates[1];
          -- A shared switchboard is not proof that two named people are the same.
          IF email_key IS NOT NULL AND lower(btrim(contact_row.email)) = email_key
             OR (person_key <> '' AND regexp_replace(lower(coalesce(contact_row.person_name, '')), '[^a-z0-9]', '', 'g') = person_key)
             OR (person_key = '' AND org_key <> '' AND regexp_replace(lower(coalesce(contact_row.org_name, '')), '[^a-z0-9]', '', 'g') = org_key) THEN
            cid := candidates[1]; linked_contacts := linked_contacts + 1;
          ELSE
            issues := issues || jsonb_build_array('Conflicting name on a matching phone; contact held, not merged.');
          END IF;
        ELSIF cardinality(candidates) > 1 THEN
          issues := issues || jsonb_build_array('Multiple possible CRM contacts; contact held, not merged.');
        ELSIF (email_key IS NOT NULL OR phone_key <> '') AND (org_key <> '' OR person_key <> '') THEN
          INSERT INTO public.outreach_contacts(kind, org_name, person_name, email, phone, source, source_ref, meta)
          VALUES (CASE WHEN src->>'seller_type' = 'broker' THEN 'broker' ELSE 'other' END,
                  nullif(r->>'org', ''), nullif(r->>'person', ''), email_key, nullif(r->>'phone', ''),
                  'muse_csv', f->>'hash' || ':' || (r->>'number'),
                  jsonb_build_object('muse', jsonb_build_object('contact_source', src->>'contact_source',
                    'seller_type', src->>'seller_type', 'verification', 'unverified', 'outreach_enabled', false)))
          RETURNING id INTO cid;
          INSERT INTO pg_temp.muse_contact_match VALUES (cid, email_key, phone_key, org_key, person_key);
          inserted_contacts := inserted_contacts + 1;
        END IF;
        IF cid IS NULL THEN held_contacts := held_contacts + 1; END IF;

        SELECT array_agg(DISTINCT asset_key) INTO matched FROM public.muse_asset_aliases
        WHERE alias_key IN (SELECT jsonb_array_elements_text(r->'aliases'));
        IF coalesce((r->>'hold')::boolean, false) THEN
          disposition := 'auction_source_hold';
        ELSIF cardinality(matched) > 1 THEN
          disposition := 'identity_conflict';
          issues := issues || jsonb_build_array('Listing aliases point to different assets; review required.');
        ELSE
          akey := matched[1];
          IF akey IS NULL THEN
            -- Never create a second lead for an exact URL already present outside this importer.
            IF EXISTS (SELECT 1 FROM pg_temp.muse_existing_urls
                       WHERE source_url IN (r->>'url', src->>'post_url')) THEN
              disposition := 'existing_lead_hold';
              issues := issues || jsonb_build_array('Source URL already exists in CRM; held for explicit linking.');
            ELSE
              akey := 'muse:' || encode(sha256(convert_to(r->>'url', 'UTF8')), 'hex');
              projection := (r->'projection') || jsonb_build_object('dedupe_key', akey);
              INSERT INTO public.homeowner_requests_staging
                (bot_source, pipeline_lead_key, property_address, distress_type, source_url, raw_payload)
              VALUES ('muse_csv', akey, r->>'title', 'NOTICE_RESEARCH', src->>'post_url',
                      jsonb_build_object('personal_property', projection, 'muse',
                        jsonb_build_object('latest', src, 'observed_on', r->>'observed_on',
                          'contact_id', cid, 'issues', issues, 'file_hash', f->>'hash')))
              RETURNING id INTO sid;
              IF sid IS NULL THEN
                akey := NULL;
                disposition := 'suppressed_identity';
                issues := issues || jsonb_build_array('CRM source identity is suppressed; not reopened.');
              ELSE
                INSERT INTO public.muse_assets(asset_key, staging_id, latest_seen)
                VALUES (akey, sid, (r->>'observed_on')::date);
                inserted_assets := inserted_assets + 1;
              END IF;
            END IF;
          ELSE
            -- Only the importer-owned namespace changes. Never write notes, contact fields,
            -- personal_property (operator classification), score, workflow or qualification.
            UPDATE public.homeowner_requests_staging s
            SET raw_payload = jsonb_set(coalesce(s.raw_payload, '{}'), '{muse}',
              jsonb_build_object('latest', src, 'observed_on', r->>'observed_on', 'contact_id', cid,
                                 'issues', issues, 'file_hash', f->>'hash'))
            FROM public.muse_assets a WHERE a.asset_key = akey AND s.id = a.staging_id
              AND a.latest_seen < (r->>'observed_on')::date;
            UPDATE public.muse_assets SET latest_seen = greatest(latest_seen, (r->>'observed_on')::date)
            WHERE asset_key = akey;
          END IF;
          IF akey IS NOT NULL THEN
            INSERT INTO public.muse_asset_aliases(alias_key, asset_key)
            SELECT value, akey FROM jsonb_array_elements_text(r->'aliases') ON CONFLICT DO NOTHING;
          END IF;
        END IF;
        IF akey IS NULL THEN held_assets := held_assets + 1; END IF;
        INSERT INTO public.muse_observations(file_hash, row_number, asset_key, contact_id, observed_on, source_row, issues, disposition)
        VALUES (f->>'hash', (r->>'number')::integer, akey, cid, (r->>'observed_on')::date, src, issues, disposition);
        observations := observations + 1;
      END LOOP;
      reports := reports || jsonb_build_array(jsonb_build_object('filename', f->>'filename', 'status', 'imported', 'rows', jsonb_array_length(f->'rows')));
    END LOOP;
    DROP TABLE pg_temp.muse_contact_match, pg_temp.muse_existing_urls;
    IF NOT p_commit THEN RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'preview rollback'; END IF;
  EXCEPTION WHEN SQLSTATE 'PZ001' THEN
    IF p_commit THEN RAISE; END IF;
  END;
  report := jsonb_build_object('committed', p_commit, 'files_imported', file_count, 'files_skipped', skipped_files,
    'observations', observations, 'assets_created', inserted_assets, 'asset_observations_held', held_assets,
    'contacts_created', inserted_contacts, 'contact_observations_linked', linked_contacts,
    'contact_observations_held', held_contacts, 'files', reports);
  RETURN report;
END;
$$;
REVOKE ALL ON FUNCTION public.import_muse_batch(jsonb, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.import_muse_batch(jsonb, boolean) TO service_role;
