-- Promotion stamped sale_date_last_seen_at with now(), so a notice last seen
-- weeks ago read as verified today on the call sheet, and sync_sale_dates then
-- ignored any sighting older than the promotion. Stamp the time the notice was
-- last seen, and never move a live value backwards. The body is otherwise the
-- function as it stands in production on 2026-12-23. Existing rows are left
-- alone; sync_sale_dates corrects them at the next sighting.

CREATE OR REPLACE FUNCTION public.promote_staged_lead(p_staging_id uuid, p_reviewer text DEFAULT 'system'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_staged    homeowner_requests_staging%ROWTYPE;
  v_existing_id uuid;
  v_action      text;
  v_seen_at     timestamptz;
BEGIN
  SELECT * INTO v_staged FROM homeowner_requests_staging WHERE id = p_staging_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'staging_id_not_found');
  END IF;
  IF v_staged.bot_source = 'mackie_wolf_trustee' AND public.mackie_notice_hold(v_staged) IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'mackie_notice_on_hold');
  END IF;
  IF v_staged.staging_status = 'verified' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_verified');
  END IF;

  -- When the notice was last actually seen: the same rule sync_sale_dates uses.
  v_seen_at := GREATEST(
    v_staged.staged_at,
    COALESCE((v_staged.phone_metadata->'notice_tracking'->>'last_seen_at')::timestamptz, v_staged.staged_at)
  );

  SELECT id INTO v_existing_id
    FROM homeowner_requests
   WHERE source = 'bot'
     AND (
       pipeline_lead_key = v_staged.pipeline_lead_key
       OR (
         v_staged.property_address IS NOT NULL
         AND lower(regexp_replace(split_part(property_address, ',', 1), '\s+', ' ', 'g'))
           = lower(regexp_replace(split_part(v_staged.property_address, ',', 1), '\s+', ' ', 'g'))
         AND substring(property_address from '\m(\d{5})\M')
           = substring(v_staged.property_address from '\m(\d{5})\M')
       )
     )
   LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    UPDATE homeowner_requests SET
      email              = COALESCE(email, v_staged.email),
      phone              = COALESCE(phone, v_staged.phone),
      full_name          = COALESCE(full_name, v_staged.full_name),
      owner_name_records = COALESCE(owner_name_records, v_staged.owner_name_records),
      county             = COALESCE(county, v_staged.county),
      property_value     = COALESCE(property_value, v_staged.property_value),
      mortgage_balance   = COALESCE(mortgage_balance, v_staged.mortgage_balance),
      alternate_phones   = COALESCE(alternate_phones, v_staged.alternate_phones),
      -- Merge staged phone intel under live keys: staged || live means
      -- live values win on conflict, staged fills the gaps.
      phone_metadata     = COALESCE(v_staged.phone_metadata, '{}'::jsonb) || COALESCE(phone_metadata, '{}'::jsonb),
      trustee_sale_date  = CASE
        WHEN v_staged.trustee_sale_date IS NULL THEN trustee_sale_date
        WHEN trustee_sale_date IS NULL THEN v_staged.trustee_sale_date
        ELSE GREATEST(trustee_sale_date, v_staged.trustee_sale_date)
      END,
      sale_date_last_seen_at = CASE
        WHEN v_staged.trustee_sale_date IS NOT NULL THEN GREATEST(sale_date_last_seen_at, v_seen_at)
        ELSE sale_date_last_seen_at
      END,
      distress_type      = COALESCE(distress_type, v_staged.distress_type),
      admin_notes        = COALESCE(NULLIF(admin_notes, ''), v_staged.admin_notes, ''),
      updated_at         = now()
    WHERE id = v_existing_id;
    v_action := 'merged';
  ELSE
    INSERT INTO homeowner_requests (
      pipeline_lead_key, source, status,
      property_address, county, full_name, owner_name_records,
      email, phone, property_value, mortgage_balance,
      alternate_phones, phone_metadata,
      trustee_sale_date, distress_type, admin_notes,
      sale_date_last_seen_at,
      submitted_at, updated_at
    ) VALUES (
      v_staged.pipeline_lead_key, 'bot', 'new',
      v_staged.property_address, v_staged.county, v_staged.full_name, v_staged.owner_name_records,
      v_staged.email, v_staged.phone, v_staged.property_value, v_staged.mortgage_balance,
      v_staged.alternate_phones, v_staged.phone_metadata,
      v_staged.trustee_sale_date, v_staged.distress_type, v_staged.admin_notes,
      CASE WHEN v_staged.trustee_sale_date IS NOT NULL THEN v_seen_at ELSE NULL END,
      now(), now()
    )
    RETURNING id INTO v_existing_id;
    v_action := 'inserted';
  END IF;

  UPDATE homeowner_requests_staging SET
    staging_status = 'verified',
    reviewed_by    = p_reviewer,
    reviewed_at    = now()
  WHERE id = p_staging_id;

  RETURN jsonb_build_object(
    'ok', true,
    'action', v_action,
    'live_id', v_existing_id,
    'staging_id', p_staging_id
  );
END;
$function$;
