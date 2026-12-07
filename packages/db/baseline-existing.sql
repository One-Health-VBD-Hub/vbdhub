-- Run once per existing database after comparing its schema with a fresh baseline.
BEGIN;

DO $$
BEGIN
  IF (
    SELECT array_agg(migration_name::text ORDER BY migration_name)
    FROM public._prisma_migrations
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
  ) IS DISTINCT FROM ARRAY[
    '20260219150000_enable_postgis',
    '20260219150938_initial',
    '20260219151200_add_dataset_spatial_gist',
    '20260323121500_add_dataset_by_taxon_martin_function',
    '20260324103000_fix_dataset_by_taxon_descendant_matching',
    '20260325140500_add_category_to_dataset_by_taxon_tiles',
    '20260803120000_remove_dataset_bbox_columns',
    '20260803130000_rename_dataset_homepage_url',
    '20260817120000_add_dataset_temporal_coverage',
    '20260817132148_remove_doi_index'
  ]::text[] OR EXISTS (
    SELECT FROM public._prisma_migrations
    WHERE finished_at IS NULL AND rolled_back_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Unexpected Prisma migration history. Verify the database before adopting the baseline.';
  END IF;
END;
$$;

-- Interpret the legacy timestamp values as UTC during conversion.
SET LOCAL TIME ZONE 'UTC';

ALTER TABLE public."Dataset"
    ALTER COLUMN "createdAt" TYPE TIMESTAMPTZ(3) USING "createdAt"::timestamptz,
    ALTER COLUMN "updatedAt" TYPE TIMESTAMPTZ(3) USING "updatedAt"::timestamptz,
    ALTER COLUMN "createdAt" SET DEFAULT now(),
    ALTER COLUMN "updatedAt" SET DEFAULT now();

ALTER TABLE public."Taxon"
    ALTER COLUMN "createdAt" TYPE TIMESTAMPTZ(3) USING "createdAt"::timestamptz,
    ALTER COLUMN "updatedAt" TYPE TIMESTAMPTZ(3) USING "updatedAt"::timestamptz,
    ALTER COLUMN "createdAt" SET DEFAULT now(),
    ALTER COLUMN "updatedAt" SET DEFAULT now();

CREATE OR REPLACE FUNCTION public.set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW."updatedAt" := statement_timestamp();
    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER set_updated_at
    BEFORE UPDATE ON public."Dataset"
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER set_updated_at
    BEFORE UPDATE ON public."Taxon"
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.schema_migrations (version varchar(255) PRIMARY KEY);
INSERT INTO public.schema_migrations (version) VALUES ('20261127160000') ON CONFLICT DO NOTHING;

COMMIT;
