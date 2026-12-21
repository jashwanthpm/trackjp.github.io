-- Store the quotation draft against its Enterprise enquiry.
-- Safe to run more than once; existing lead records are preserved.
alter table public.enterprise_leads
  add column if not exists quote jsonb;
