-- 1. The fleet migration limited delivery_status to pending/out_for_delivery/delivered/failed,
--    but the app also writes 'returned' (driver return), 'cancelled' and 'on_hold' (dispatch).
--    Those updates were rejected by the check, so the driver "return" silently did nothing.
alter table public.orders drop constraint if exists orders_delivery_status_check;
alter table public.orders add constraint orders_delivery_status_check check (
  delivery_status in ('pending', 'out_for_delivery', 'delivered', 'failed', 'returned', 'cancelled', 'on_hold')
);

-- 2. The latest driver refusal, so Dispatch can show "Refused by <driver>" before reassigning.
alter table public.orders
  add column if not exists refused_by_driver_id uuid references public.drivers(id) on delete set null,
  add column if not exists refused_reason text,
  add column if not exists refused_at timestamptz;
