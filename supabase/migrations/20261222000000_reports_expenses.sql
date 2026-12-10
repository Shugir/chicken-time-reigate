-- Reports foundation: shop expenses for bookkeeping, and the real Stripe fee per order.

create table if not exists public.expenses (
  id              uuid primary key default gen_random_uuid(),
  expense_date    date not null,
  category        text not null check (category in (
                    'food_stock', 'packaging', 'rent_rates', 'utilities', 'staff_wages', 'driver_payouts',
                    'marketing', 'equipment_maintenance', 'delivery_platform', 'software_fees', 'other')),
  description     text not null check (char_length(btrim(description)) between 1 and 200),
  supplier        text check (char_length(supplier) <= 120),
  -- Gross amount paid, VAT included.
  amount_pence    integer not null check (amount_pence > 0),
  vat_reclaimable boolean not null default false,
  -- Input VAT inside amount_pence, for the VAT return. Zero unless reclaimable.
  vat_pence       integer not null default 0 check (vat_pence >= 0),
  payment_method  text not null check (payment_method in ('bank_transfer', 'card', 'cash', 'direct_debit', 'other')),
  reference       text check (char_length(reference) <= 80),
  notes           text check (char_length(notes) <= 1000),
  created_by      text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint expenses_vat_within_gross check (vat_pence <= amount_pence),
  constraint expenses_vat_only_if_reclaimable check (vat_reclaimable or vat_pence = 0)
);

create index if not exists expenses_expense_date_idx on public.expenses (expense_date desc);

drop trigger if exists trg_expenses_updated_at on public.expenses;
create trigger trg_expenses_updated_at
  before update on public.expenses
  for each row execute function set_updated_at();

alter table public.expenses enable row level security;
grant all on public.expenses to service_role;

-- What Stripe actually kept, from the charge's balance transaction. Null until synced.
alter table public.orders
  add column if not exists stripe_fee_pence     integer,
  add column if not exists stripe_net_pence     integer,
  add column if not exists stripe_balance_tx_id text,
  add column if not exists stripe_fee_synced_at timestamptz;
