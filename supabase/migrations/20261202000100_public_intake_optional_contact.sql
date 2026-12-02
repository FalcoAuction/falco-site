-- A missing email/funding answer is unknown, not a fabricated address or "No".
-- Apply before deploying the public-intake UI. No existing values are changed.
begin;
alter table public.homeowner_requests alter column email drop not null;
alter table public.buyer_registrations alter column cash_ready drop not null;
alter table public.buyer_registrations alter column cash_ready drop default;
commit;
