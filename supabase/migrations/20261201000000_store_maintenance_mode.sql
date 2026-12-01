-- Store Maintenance Mode.
--
-- When `maintenance_mode` is on, every storefront request is rewritten to
-- /maintenance with a 503 so customers cannot browse or order while the shop is
-- being worked on. Signed-in staff keep full access (see proxy.ts), and Stripe
-- webhooks plus the auth routes are never blocked.
--
-- The two text columns are optional: blank means the maintenance page uses its
-- own warm default copy instead of an empty line.

alter table store_settings
  add column if not exists maintenance_mode    boolean not null default false,
  add column if not exists maintenance_message text,
  add column if not exists maintenance_eta     text;

comment on column store_settings.maintenance_mode is
  'When true, visitors are shown the maintenance page (HTTP 503). Staff with a staff_permissions row keep access.';
comment on column store_settings.maintenance_message is
  'Optional copy shown on the maintenance page. Blank falls back to the built-in message.';
comment on column store_settings.maintenance_eta is
  'Optional return note shown as a pill, e.g. "Back at 6:00 PM".';
