-- migrate:up
-- Schema at the handover from Prisma to dbmate.

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TYPE "SourceDb" AS ENUM ('gbif', 'proteomexchange', 'vecdyn', 'vectraits', 'hub');

CREATE TYPE "DatasetCategory" AS ENUM ('occurrence', 'abundance', 'traits', 'proteomics', 'epidemiology');

CREATE TYPE "TaxonRank" AS ENUM ('kingdom', 'phylum', 'class', 'order', 'family', 'genus', 'species', 'subspecies');

CREATE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW."updatedAt" := statement_timestamp();
    RETURN NEW;
END;
$$;

CREATE TABLE "Dataset" (
    "id" TEXT PRIMARY KEY,
    "sourceDb" "SourceDb" NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "title" TEXT,
    "description" TEXT,
    "sourceUrl" TEXT,
    "doi" TEXT,
    "publisher" TEXT,
    "license" TEXT,
    "category" "DatasetCategory" NOT NULL,
    "publishedAt" TIMESTAMP(3),
    "raw" JSONB NOT NULL DEFAULT '{}',
    "spatialGeom" geometry(GEOMETRY, 4326),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
    "temporalStart" DATE,
    "temporalEnd" DATE
);

CREATE INDEX "Dataset_sourceDb_idx" ON "Dataset"("sourceDb");
CREATE INDEX "Dataset_category_idx" ON "Dataset"("category");
CREATE INDEX "Dataset_publishedAt_idx" ON "Dataset"("publishedAt");
CREATE INDEX "Dataset_sourceDb_category_publishedAt_idx" ON "Dataset"("sourceDb", "category", "publishedAt");
CREATE UNIQUE INDEX "Dataset_sourceDb_sourceKey_key" ON "Dataset"("sourceDb", "sourceKey");
CREATE INDEX dataset_spatial_gist
    ON "Dataset" USING GIST ("spatialGeom")
    WHERE "spatialGeom" IS NOT NULL;
CREATE INDEX "Dataset_temporalStart_idx" ON "Dataset"("temporalStart");
CREATE INDEX "Dataset_temporalEnd_idx" ON "Dataset"("temporalEnd");

CREATE TRIGGER set_updated_at
    BEFORE UPDATE ON "Dataset"
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE "Taxon" (
    "gbifTaxonId" INTEGER PRIMARY KEY,
    "scientificName" TEXT NOT NULL,
    "nameNorm" TEXT NOT NULL,
    "rank" "TaxonRank",
    "parentGbifTaxonId" INTEGER,
    "kingdomId" INTEGER,
    "phylumId" INTEGER,
    "classId" INTEGER,
    "orderId" INTEGER,
    "familyId" INTEGER,
    "genusId" INTEGER,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),

    CONSTRAINT "Taxon_parentGbifTaxonId_fkey" FOREIGN KEY ("parentGbifTaxonId")
        REFERENCES "Taxon"("gbifTaxonId") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Taxon_kingdomId_fkey" FOREIGN KEY ("kingdomId")
        REFERENCES "Taxon"("gbifTaxonId") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Taxon_phylumId_fkey" FOREIGN KEY ("phylumId")
        REFERENCES "Taxon"("gbifTaxonId") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Taxon_classId_fkey" FOREIGN KEY ("classId")
        REFERENCES "Taxon"("gbifTaxonId") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Taxon_orderId_fkey" FOREIGN KEY ("orderId")
        REFERENCES "Taxon"("gbifTaxonId") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Taxon_familyId_fkey" FOREIGN KEY ("familyId")
        REFERENCES "Taxon"("gbifTaxonId") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Taxon_genusId_fkey" FOREIGN KEY ("genusId")
        REFERENCES "Taxon"("gbifTaxonId") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "Taxon_rank_idx" ON "Taxon"("rank");
CREATE INDEX "Taxon_nameNorm_idx" ON "Taxon"("nameNorm");
CREATE INDEX "Taxon_rank_nameNorm_idx" ON "Taxon"("rank", "nameNorm");
CREATE INDEX "Taxon_kingdomId_idx" ON "Taxon"("kingdomId");
CREATE INDEX "Taxon_phylumId_idx" ON "Taxon"("phylumId");
CREATE INDEX "Taxon_classId_idx" ON "Taxon"("classId");
CREATE INDEX "Taxon_orderId_idx" ON "Taxon"("orderId");
CREATE INDEX "Taxon_familyId_idx" ON "Taxon"("familyId");
CREATE INDEX "Taxon_genusId_idx" ON "Taxon"("genusId");

CREATE TRIGGER set_updated_at
    BEFORE UPDATE ON "Taxon"
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE "DatasetTaxon" (
    "datasetId" TEXT NOT NULL,
    "gbifTaxonId" INTEGER NOT NULL,

    CONSTRAINT "DatasetTaxon_pkey" PRIMARY KEY ("datasetId", "gbifTaxonId"),
    CONSTRAINT "DatasetTaxon_datasetId_fkey" FOREIGN KEY ("datasetId")
        REFERENCES "Dataset"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DatasetTaxon_gbifTaxonId_fkey" FOREIGN KEY ("gbifTaxonId")
        REFERENCES "Taxon"("gbifTaxonId") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "DatasetTaxon_gbifTaxonId_datasetId_idx" ON "DatasetTaxon"("gbifTaxonId", "datasetId");

CREATE OR REPLACE FUNCTION public.dataset_by_taxon(
    z integer,
    x integer,
    y integer,
    query_params json DEFAULT '{}'::json
)
RETURNS bytea
LANGUAGE plpgsql
STABLE
PARALLEL SAFE
AS $$
DECLARE
    mvt bytea;
    requested_taxon_ids integer[];
    matching_taxon_ids integer[];
BEGIN
    IF coalesce(query_params->>'taxonKey', '') <> '' THEN
        requested_taxon_ids := string_to_array(
            regexp_replace(query_params->>'taxonKey', '\s+', '', 'g'),
            ','
        )::integer[];

        SELECT coalesce(array_agg(DISTINCT t."gbifTaxonId"), '{}'::integer[])
        INTO matching_taxon_ids
        FROM "Taxon" t
        WHERE t."gbifTaxonId" = ANY (requested_taxon_ids)
            OR t."kingdomId" = ANY (requested_taxon_ids)
            OR t."phylumId" = ANY (requested_taxon_ids)
            OR t."classId" = ANY (requested_taxon_ids)
            OR t."orderId" = ANY (requested_taxon_ids)
            OR t."familyId" = ANY (requested_taxon_ids)
            OR t."genusId" = ANY (requested_taxon_ids);
    END IF;

    SELECT INTO mvt
        ST_AsMVT(tile, 'dataset_by_taxon', 4096, 'geom')
    FROM (
        SELECT
            ST_AsMVTGeom(
                ST_Transform(ST_CurveToLine(dataset."spatialGeom"), 3857),
                ST_TileEnvelope(z, x, y),
                4096,
                64,
                true
            ) AS geom,
            dataset.id::text AS id,
            dataset.category::text AS category,
            dataset."sourceDb"::text AS "sourceDb",
            dataset."sourceKey"::text AS "sourceKey",
            dataset.title::text AS title
        FROM "Dataset" AS dataset
        WHERE dataset."spatialGeom" IS NOT NULL
            -- Compare in the stored CRS so PostgreSQL can use the spatial index.
            AND dataset."spatialGeom" && ST_Transform(ST_TileEnvelope(z, x, y), 4326)
            AND (
                requested_taxon_ids IS NULL
                OR EXISTS (
                    SELECT 1
                    FROM "DatasetTaxon" AS dataset_taxon
                    WHERE dataset_taxon."datasetId" = dataset.id
                        AND dataset_taxon."gbifTaxonId" = ANY (matching_taxon_ids)
                )
            )
    ) AS tile
    WHERE geom IS NOT NULL;

    RETURN mvt;
END;
$$;

COMMENT ON FUNCTION public.dataset_by_taxon(integer, integer, integer, json) IS
'{"description":"Dataset tiles filtered by GBIF taxon IDs","vector_layers":[{"id":"dataset_by_taxon","fields":{"id":"String","category":"String","sourceDb":"String","sourceKey":"String","title":"String"}}]}';

-- migrate:down
DO $$
BEGIN
    RAISE EXCEPTION 'The schema baseline cannot be rolled back';
END;
$$;
