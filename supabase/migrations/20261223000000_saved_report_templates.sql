-- Report Builder: saved custom A4 report layouts (blocks, order, period, orientation, density).

create table if not exists public.saved_report_templates (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (char_length(description) <= 300),
  -- Validated by lib/reports/builder.ts parseConfig before every write.
  config_json jsonb not null check (jsonb_typeof(config_json) = 'object'),
  created_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists saved_report_templates_updated_at_idx on public.saved_report_templates (updated_at desc);

drop trigger if exists trg_saved_report_templates_updated_at on public.saved_report_templates;
create trigger trg_saved_report_templates_updated_at
  before update on public.saved_report_templates
  for each row execute function set_updated_at();

-- Only the service role (behind requireReports) reads or writes templates.
alter table public.saved_report_templates enable row level security;
grant all on public.saved_report_templates to service_role;
