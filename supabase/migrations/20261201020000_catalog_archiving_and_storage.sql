-- Add soft-archive and private image_path columns to catalog tables
ALTER TABLE public.menu_categories
  ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz NULL;

ALTER TABLE public.menu_items
  ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS image_path text NULL;

CREATE INDEX IF NOT EXISTS menu_categories_active_idx
  ON public.menu_categories (tenant_id, restaurant_id, is_archived, sort_order);

CREATE INDEX IF NOT EXISTS menu_items_active_idx
  ON public.menu_items (tenant_id, restaurant_id, is_archived, is_available, sort_order);

-- Private Supabase Storage bucket for restaurant menu media
INSERT INTO storage.buckets (id, name, public)
VALUES ('cheffia-menu-media', 'cheffia-menu-media', false)
ON CONFLICT (id) DO UPDATE SET public = false;

-- Storage RLS policies scoped by namespace: <tenant_id>/<restaurant_id>/<filename>
DROP POLICY IF EXISTS "Restaurant members can read menu media" ON storage.objects;
CREATE POLICY "Restaurant members can read menu media"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'cheffia-menu-media'
    AND array_length(storage.foldername(name), 1) >= 2
    AND (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    AND (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
    AND public.has_restaurant_membership(
      (storage.foldername(name))[1]::uuid,
      (storage.foldername(name))[2]::uuid
    )
  );

DROP POLICY IF EXISTS "Restaurant members can upload menu media" ON storage.objects;
CREATE POLICY "Restaurant members can upload menu media"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'cheffia-menu-media'
    AND array_length(storage.foldername(name), 1) >= 2
    AND (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    AND (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
    AND public.has_restaurant_membership(
      (storage.foldername(name))[1]::uuid,
      (storage.foldername(name))[2]::uuid
    )
  );

DROP POLICY IF EXISTS "Restaurant members can update menu media" ON storage.objects;
CREATE POLICY "Restaurant members can update menu media"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'cheffia-menu-media'
    AND array_length(storage.foldername(name), 1) >= 2
    AND (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    AND (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
    AND public.has_restaurant_membership(
      (storage.foldername(name))[1]::uuid,
      (storage.foldername(name))[2]::uuid
    )
  );

DROP POLICY IF EXISTS "Restaurant members can delete menu media" ON storage.objects;
CREATE POLICY "Restaurant members can delete menu media"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'cheffia-menu-media'
    AND array_length(storage.foldername(name), 1) >= 2
    AND (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    AND (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
    AND public.has_restaurant_membership(
      (storage.foldername(name))[1]::uuid,
      (storage.foldername(name))[2]::uuid
    )
  );
