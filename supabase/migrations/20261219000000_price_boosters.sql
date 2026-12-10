-- Price Booster: temporary markups computed over base prices, never written into
-- menu_items or deals. One row per mode; at most one row may be enabled at a time.

create table if not exists public.price_boosters (
  mode            text primary key check (mode in ('all', 'days', 'category', 'products')),
  enabled         boolean      not null default false,
  adjustment_type text         not null default 'percent' check (adjustment_type in ('percent', 'fixed')),
  amount          numeric(6,2) not null default 0,
  include_options boolean      not null default false,
  include_deals   boolean      not null default false,
  days            smallint[]   not null default '{}',
  categories      text[]       not null default '{}',
  products        jsonb        not null default '[]'::jsonb,
  per_product     boolean      not null default false,
  updated_at      timestamptz  not null default now(),
  updated_by      text,
  -- Typo guard, mirrored in lib/pricing/price-booster.ts: no 500% or £50 boosts.
  constraint price_boosters_amount_cap check (
    amount >= 0 and (
      (adjustment_type = 'percent' and amount <= 50) or
      (adjustment_type = 'fixed'   and amount <= 5)
    )
  ),
  constraint price_boosters_days_valid check (days <@ array[1,2,3,4,5,6,7]::smallint[]),
  constraint price_boosters_products_array check (jsonb_typeof(products) = 'array')
);

-- Single active mode, enforced by the database itself: a second enabled row fails.
create unique index if not exists price_boosters_one_enabled
  on public.price_boosters ((true)) where enabled;

insert into public.price_boosters (mode) values ('all'), ('days'), ('category'), ('products')
  on conflict (mode) do nothing;

-- Read and written only by the server (service role). No policies: RLS denies the
-- anon/authenticated API roles.
alter table public.price_boosters enable row level security;
grant all on public.price_boosters to service_role;
