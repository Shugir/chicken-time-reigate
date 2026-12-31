-- What staff choose for the public homepage in Design Page > HomePage: the hero picture and
-- the row of products. One row. Additive.
-- To undo: DROP TABLE public.homepage_settings; the homepage goes back to its default picture
-- and an automatic pick from the menu.
CREATE TABLE IF NOT EXISTS public.homepage_settings (
  id            int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  -- Path in the site-images bucket. NULL: the default picture that ships with the site.
  hero_image    text,
  products_mode text NOT NULL DEFAULT 'auto' CHECK (products_mode IN ('auto', 'products', 'categories')),
  -- [{"id": "<menu item>", "badge": "HOT" | "POPULAR" | null}], in the order shown.
  products      jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(products) = 'array'),
  category_ids  uuid[] NOT NULL DEFAULT '{}',
  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    text
);
INSERT INTO public.homepage_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Read and written only by the server (service role), which checks the staff permission.
ALTER TABLE public.homepage_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.homepage_settings FROM anon, authenticated;

-- Public to look at. No upload policy on purpose: menu-images lets any signed-in user write,
-- and the homepage picture must only change through the checked upload.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('site-images', 'site-images', true, 10485760, ARRAY['image/webp'])
ON CONFLICT (id) DO UPDATE SET public = true, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;
