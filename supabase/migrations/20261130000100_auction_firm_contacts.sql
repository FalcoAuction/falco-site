-- Auction firm contacts Patrick gave on 2026-11-30, shown on /crm/firms.
-- Data only: four outreach_contacts rows (kind auction_firm, source
-- partner_contact, source_ref "<firm slug>:<person>"). No schema change.
-- No terms are signed with any of these firms (meta.terms_signed false).
-- No email, so no outreach campaign can send to these rows. Jeff Morris's
-- email is already on his 11/8 auction_research row (email is unique), so
-- the profile shows it from there.
--
-- The earlier auction_research rows for Comas Montgomery and McLemore stay
-- as they were; /crm/firms reads both.
--
-- Re-runnable: ON CONFLICT on the (source, source_ref) unique index.
-- Rollback:
--   DELETE FROM public.outreach_contacts WHERE source = 'partner_contact'
--     AND source_ref IN ('james-r-cash:jay-cash', 'comas-montgomery:john-montgomery', 'mclemore:will-mclemore', 'morris:jeff-morris');
BEGIN;
INSERT INTO public.outreach_contacts (kind, org_name, person_name, phone, county, source, source_ref, meta)
VALUES
  ('auction_firm', 'James R. Cash Auctions', 'Jay Cash', '(615) 785-8982', NULL, 'partner_contact', 'james-r-cash:jay-cash',
    '{"firm_slug": "james-r-cash", "given_by": "Patrick", "given_on": "2026-11-30", "terms_signed": false}'::jsonb),
  ('auction_firm', 'Comas Montgomery', 'John Montgomery', '(615) 631-3468', 'Rutherford', 'partner_contact', 'comas-montgomery:john-montgomery',
    '{"firm_slug": "comas-montgomery", "given_by": "Patrick", "given_on": "2026-11-30", "terms_signed": false}'::jsonb),
  ('auction_firm', 'McLemore Auctions', 'Will McLemore', '(615) 636-9602', 'Davidson', 'partner_contact', 'mclemore:will-mclemore',
    '{"firm_slug": "mclemore", "given_by": "Patrick", "given_on": "2026-11-30", "terms_signed": false}'::jsonb),
  ('auction_firm', 'Morris Realty & Auction', 'Jeff Morris', '(901) 634-1799', 'Shelby', 'partner_contact', 'morris:jeff-morris',
    '{"firm_slug": "morris", "given_by": "Patrick", "given_on": "2026-11-30", "role": "Secondary, Memphis", "terms_signed": false}'::jsonb)
ON CONFLICT (source, source_ref) DO NOTHING;
COMMIT;
