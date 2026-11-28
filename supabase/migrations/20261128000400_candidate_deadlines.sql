-- Supports the bounded priority pass; the background cursor covers undated records.
create index if not exists staging_unvalued_deadline_candidates
on public.homeowner_requests_staging (trustee_sale_date, id)
where property_value is null and staging_status <> 'rejected';
