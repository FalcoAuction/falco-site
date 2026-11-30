-- Powell Auction & Realty contact Patrick gave on 2026-11-30 (Kenny
-- Phillips), shown on /crm/firms. Data only: one outreach_contacts row,
-- same shape as 20261130000100_auction_firm_contacts.sql. No schema change.
-- The call notes are verbal; meta.terms_signed stays false.
-- No email: kenny@powellauction.com is already on his 11/8 auction_research
-- row (email is unique), and the profile shows it from there.
--
-- Re-runnable: ON CONFLICT on the (source, source_ref) unique index.
-- Rollback:
--   DELETE FROM public.outreach_contacts WHERE source = 'partner_contact' AND source_ref = 'powell:kenny-phillips';
BEGIN;
INSERT INTO public.outreach_contacts (kind, org_name, person_name, phone, county, source, source_ref, meta)
VALUES
  ('auction_firm', 'Powell Auction & Realty', 'Kenny Phillips', '(865) 679-6875', 'Knox', 'partner_contact', 'powell:kenny-phillips',
    '{"firm_slug": "powell", "given_by": "Patrick", "given_on": "2026-11-30", "terms_signed": false, "follow_up": "call when licensed",
      "call_notes": ["said he would do a 20% split (verbal)", "has worked pre-foreclosure and foreclosure", "already works with banks to auction", "call him when licensed"]}'::jsonb)
ON CONFLICT (source, source_ref) DO NOTHING;
COMMIT;
