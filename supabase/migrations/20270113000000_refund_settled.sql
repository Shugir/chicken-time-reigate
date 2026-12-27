-- A refund Stripe accepted can fail days later, usually because the card is closed, and the
-- customer then has to be repaid. These record that staff did so, which clears the alert.
-- Additive. To undo: drop the two columns.
ALTER TABLE public.refunds
  ADD COLUMN settled_at timestamptz,
  ADD COLUMN settled_by text;
COMMENT ON COLUMN public.refunds.settled_at IS 'When staff marked the customer of a failed refund as repaid.';
