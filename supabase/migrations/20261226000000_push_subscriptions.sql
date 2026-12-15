-- Web Push subscriptions for the four installable apps (Phase 2).
--
-- Additive only: one new table, nothing else touched. One row per browser push endpoint.
-- Staff and driver rows carry user_id (and driver_id); customer rows are scoped to a single
-- order_id. Every read and write goes through server routes using the service-role client,
-- so RLS is on with no policies: anon and authenticated clients can do nothing here.

create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  role        text not null check (role in ('admin', 'kitchen', 'driver', 'customer')),
  user_id     uuid null references auth.users(id) on delete cascade,
  driver_id   uuid null references public.drivers(id) on delete cascade,
  order_id    uuid null references public.orders(id) on delete cascade,
  user_agent  text null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists push_subscriptions_role_idx      on public.push_subscriptions (role);
create index if not exists push_subscriptions_driver_id_idx on public.push_subscriptions (driver_id);
create index if not exists push_subscriptions_order_id_idx  on public.push_subscriptions (order_id);

alter table public.push_subscriptions enable row level security;

revoke all on table public.push_subscriptions from anon, authenticated;
