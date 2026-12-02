-- Announced in falco-workspace/STATUS.md before authoring. Not applied here.
-- Extend reviewed Florida report coverage without replacing scoring logic
-- added by other migrations. Fail explicitly if that list has changed.
DO $migration$
DECLARE
  definition text;
  previous text := '(''miami-dade'',''broward'',''palm beach'',''hillsborough'',''orange'',''pinellas'',''duval'',''lee'',''collier'',''sarasota'')';
  previous_citrus text := '(''miami-dade'',''broward'',''palm beach'',''hillsborough'',''orange'',''pinellas'',''duval'',''lee'',''collier'',''sarasota'',''citrus'')';
  expanded text := '(''miami-dade'',''broward'',''palm beach'',''hillsborough'',''orange'',''pinellas'',''duval'',''lee'',''collier'',''sarasota'',''citrus'',''bay'',''calhoun'',''desoto'',''dixie'',''hardee'',''hernando'',''highlands'',''holmes'',''madison'',''okeechobee'',''osceola'',''sumter'',''suwannee'',''taylor'')';
  anchor text := 'SELECT array_remove(ARRAY[';
  subject_guard text := E'\n    CASE WHEN s.raw_payload->>''court_subject_unverified'' = ''true'' THEN ''fl_subject_property_unverified'' END,';
  report_guard text := E'\n    CASE WHEN s.raw_payload->>''fl_public_report'' = ''true'' AND NOT coalesce(s.raw_payload->''pilot_review''->>''manual'' = ''true'' AND s.raw_payload->''pilot_review''->>''route'' = ''first_trace_review'', false) THEN ''fl_public_report_research'' END,';
  probate_path text := 's.raw_payload->>''source'' = ''hillsclerk_daily''';
  florida_probate_path text := 's.raw_payload->>''source'' IN (''hillsclerk_daily'', ''pinellas_clerk_daily'', ''citrus_clerk_bulk'')';
BEGIN
  definition := pg_get_functiondef('public.lead_quality_reasons(public.homeowner_requests_staging)'::regprocedure);
  IF strpos(definition, expanded) = 0 THEN
    IF (length(definition) - length(replace(definition, previous_citrus, ''))) / length(previous_citrus) = 1 THEN
      definition := replace(definition, previous_citrus, expanded);
    ELSIF (length(definition) - length(replace(definition, previous, ''))) / length(previous) = 1 THEN
      definition := replace(definition, previous, expanded);
    ELSE
      RAISE EXCEPTION 'Expected exactly one existing Florida county list; review current scoring definition';
    END IF;
  END IF;
  IF strpos(definition, 'fl_subject_property_unverified') = 0 THEN
    IF (length(definition) - length(replace(definition, anchor, ''))) / length(anchor) <> 1 THEN
      RAISE EXCEPTION 'Expected existing reason array; review current scoring definition';
    END IF;
    definition := replace(definition, anchor, anchor || subject_guard);
  END IF;
  -- Published reports are research evidence even when the assessor matches.
  -- Expanding geographic coverage must never clear their manual-review hold.
  IF strpos(definition, 'fl_public_report_research') = 0 THEN
    IF (length(definition) - length(replace(definition, anchor, ''))) / length(anchor) <> 1 THEN
      RAISE EXCEPTION 'Expected existing reason array; review current scoring definition';
    END IF;
    definition := replace(definition, anchor, anchor || report_guard);
  END IF;
  -- The new clerks use the same petitioner/address fields as Hillsborough.
  -- This only recognizes that existing contact path after property review.
  IF strpos(definition, florida_probate_path) = 0 THEN
    IF (length(definition) - length(replace(definition, probate_path, ''))) / length(probate_path) <> 1 THEN
      RAISE EXCEPTION 'Expected existing clerk probate contact path; review current definition';
    END IF;
    definition := replace(definition, probate_path, florida_probate_path);
  END IF;
  EXECUTE definition;
END;
$migration$;
