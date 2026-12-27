-- First-party visitor counts for /admin/marketing/overview, and the order figures shown beside them.
-- Additive. To undo: drop the three functions, then site_visitors, site_page_views and site_visit_salts.
--
-- Nothing here identifies a person. The server sends a keyed hash of the address and browser, never the
-- address itself, and it is hashed again with a random value that exists for one day only. Once that is
-- deleted, a row cannot be traced back or matched to the same visitor on another day. So visitors are
-- counted per day: someone who comes on two days counts twice in a week or a month.

CREATE TABLE public.site_visit_salts (
  day  date PRIMARY KEY,
  salt text NOT NULL DEFAULT gen_random_uuid()::text || gen_random_uuid()::text
);

CREATE TABLE public.site_visitors (
  day        date NOT NULL,
  visitor    bytea NOT NULL,
  network    bytea NOT NULL,
  views      integer NOT NULL DEFAULT 1,
  sessions   integer NOT NULL DEFAULT 1,
  first_seen timestamptz NOT NULL DEFAULT now(),
  last_seen  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (day, visitor)
);
CREATE INDEX site_visitors_network_idx ON public.site_visitors (day, network);

CREATE TABLE public.site_page_views (
  day   date NOT NULL,
  path  text NOT NULL CHECK (path ~ '^/[a-z0-9-]{0,40}$'),
  views integer NOT NULL DEFAULT 1,
  PRIMARY KEY (day, path)
);

ALTER TABLE public.site_visit_salts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_visitors    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_page_views  ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.site_visit_salts, public.site_visitors, public.site_page_views FROM public, anon, authenticated, service_role;

-- 1. Count one page view ---------------------------------------------------------------------
-- The limits stop a script from filling the table or making the figures meaningless: 500 views per
-- visitor, 200 visitors per network and 20,000 visitors in all, per day. A new session starts after
-- 30 minutes without a view.
CREATE FUNCTION public.record_page_view(p_visitor text, p_network text, p_path text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE
  v_day date := (now() AT TIME ZONE 'Europe/London')::date;
  v_salt text; v_visitor bytea; v_network bytea;
BEGIN
  IF p_visitor IS NULL OR p_network IS NULL OR p_path IS NULL
     OR p_visitor !~ '^[0-9a-f]{64}$' OR p_network !~ '^[0-9a-f]{64}$' OR p_path !~ '^/[a-z0-9-]{0,40}$' THEN
    RAISE EXCEPTION 'bad page view' USING ERRCODE = '22023';
  END IF;

  SELECT salt INTO v_salt FROM site_visit_salts WHERE day = v_day;
  IF NOT FOUND THEN
    -- First view of the day: forget yesterday's salt, and counts older than about 13 months.
    INSERT INTO site_visit_salts (day) VALUES (v_day) ON CONFLICT DO NOTHING;
    DELETE FROM site_visit_salts WHERE day < v_day;
    DELETE FROM site_visitors    WHERE day < v_day - 400;
    DELETE FROM site_page_views  WHERE day < v_day - 400;
    SELECT salt INTO v_salt FROM site_visit_salts WHERE day = v_day;
  END IF;
  v_visitor := sha256(convert_to(v_salt || p_visitor, 'UTF8'));
  v_network := sha256(convert_to(v_salt || p_network, 'UTF8'));

  UPDATE site_visitors
     SET views = views + 1, sessions = sessions + (last_seen < now() - interval '30 minutes')::int, last_seen = now()
   WHERE day = v_day AND visitor = v_visitor AND views < 500;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM site_visitors WHERE day = v_day AND visitor = v_visitor)
       OR (SELECT count(*) FROM site_visitors WHERE day = v_day AND network = v_network) >= 200
       OR (SELECT count(*) FROM site_visitors WHERE day = v_day) >= 20000 THEN
      RETURN;
    END IF;
    INSERT INTO site_visitors (day, visitor, network) VALUES (v_day, v_visitor, v_network)
      ON CONFLICT (day, visitor) DO UPDATE SET views = site_visitors.views + 1, last_seen = now();
  END IF;

  INSERT INTO site_page_views (day, path) VALUES (v_day, p_path)
    ON CONFLICT (day, path) DO UPDATE SET views = site_page_views.views + 1;
END $$;

-- 2. Read the counts ---------------------------------------------------------------------------
CREATE FUNCTION public.site_traffic(p_from date, p_pages_from date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT jsonb_build_object(
    'since', (SELECT min(first_seen) FROM site_visitors WHERE day = (SELECT min(day) FROM site_visitors)),
    'days', (SELECT COALESCE(jsonb_agg(to_jsonb(d) ORDER BY d.day), '[]') FROM (
      SELECT day, count(*) AS visitors, sum(sessions) AS sessions, sum(views) AS views
        FROM site_visitors WHERE day >= p_from GROUP BY day) d),
    'pages', (SELECT COALESCE(jsonb_agg(to_jsonb(p)), '[]') FROM (
      SELECT path, sum(views) AS views FROM site_page_views WHERE day >= p_pages_from
       GROUP BY path ORDER BY sum(views) DESC, path LIMIT 8) p))
$$;

-- 3. Orders in a period, and who placed them -----------------------------------------------------
-- "Paid" follows isPaidSale in lib/admin/pipeline.ts. Customers are matched by email, else account,
-- else phone. New means no paid order before the period.
CREATE FUNCTION public.marketing_order_stats(p_from timestamptz, p_to timestamptz)
RETURNS TABLE (orders bigint, gross_pence bigint, refunds_pence bigint, new_customers bigint, returning_customers bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  WITH paid AS (
    SELECT created_at, round(total_amount * 100)::bigint AS pence,
           COALESCE(NULLIF(lower(trim(customer_email)), ''), user_id::text, NULLIF(regexp_replace(customer_phone, '\D', '', 'g'), '')) AS customer
      FROM orders
     WHERE created_at < p_to
       AND (status NOT IN ('pending', 'pending_approval', 'cancelled')
            OR (status = 'cancelled' AND stripe_payment_intent_id <> '' AND (accepted_at IS NOT NULL OR refunded_amount > 0)))
  ),
  customers AS (
    SELECT min(created_at) AS first_order FROM paid WHERE customer IS NOT NULL GROUP BY customer HAVING max(created_at) >= p_from
  )
  SELECT (SELECT count(*) FROM paid WHERE created_at >= p_from),
         (SELECT COALESCE(sum(pence), 0)::bigint FROM paid WHERE created_at >= p_from),
         (SELECT COALESCE(sum(amount_pence), 0)::bigint FROM refunds WHERE status = 'succeeded' AND created_at >= p_from AND created_at < p_to),
         (SELECT count(*) FROM customers WHERE first_order >= p_from),
         (SELECT count(*) FROM customers WHERE first_order < p_from)
$$;

REVOKE ALL ON FUNCTION public.record_page_view(text, text, text), public.site_traffic(date, date),
  public.marketing_order_stats(timestamptz, timestamptz) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_page_view(text, text, text), public.site_traffic(date, date),
  public.marketing_order_stats(timestamptz, timestamptz) TO service_role;
