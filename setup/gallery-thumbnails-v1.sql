-- Optional public derivatives; existing originals and old clients remain valid.
BEGIN;
ALTER TABLE public.gallery_images ADD COLUMN IF NOT EXISTS thumbnail_url text;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.gallery_images'::regclass AND conname='gallery_thumbnail_public') THEN
  ALTER TABLE public.gallery_images ADD CONSTRAINT gallery_thumbnail_public CHECK (
   thumbnail_url IS NULL OR (char_length(thumbnail_url)<=2048 AND thumbnail_url ~ '^https://[^/?#]+/storage/v1/object/public/gallery/[^?#]+$')
  );
 END IF;
END $$;
COMMENT ON COLUMN public.gallery_images.thumbnail_url IS 'Public pre-generated preview; original image_url is preserved. No private uploads.';
COMMIT;
