-- UK VAT registration number, printed as "VAT No: …" when the VAT line is switched on.
alter table public.store_settings
  add column if not exists vat_number text
    check (vat_number is null or char_length(vat_number) <= 20);
