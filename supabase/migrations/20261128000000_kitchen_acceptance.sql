-- Part 1 of 2: the enum value itself.
--
-- Postgres forbids referencing a newly added enum value in the same transaction
-- that adds it ("unsafe use of new value"), so the column, index and comments
-- that use 'pending_approval' live in 20261128000001_kitchen_acceptance_columns.sql.

alter type order_status add value if not exists 'pending_approval';
