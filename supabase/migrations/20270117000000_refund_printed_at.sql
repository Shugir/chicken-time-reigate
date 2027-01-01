-- When a refund slip was claimed for automatic printing. A device sets this before it prints,
-- so the Refunds page and the kitchen board can never both print the same refund.
-- Refunds made before this migration count as already printed: the default fills them in and
-- is then removed, so new refunds start empty.
-- Additive and safe to run twice. To undo: drop the column.
ALTER TABLE public.refunds ADD COLUMN IF NOT EXISTS printed_at timestamptz DEFAULT now();
ALTER TABLE public.refunds ALTER COLUMN printed_at DROP DEFAULT;
COMMENT ON COLUMN public.refunds.printed_at IS 'When a device claimed this refund slip for automatic printing. Null: not printed yet.';
