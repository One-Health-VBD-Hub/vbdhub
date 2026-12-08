import type { Database } from '@vbdhub/db';
import { sql } from 'kysely';

export interface Coordinate {
  lat: number;
  lon: number;
}

export async function upsertSpatialGeometry(
  db: Database,
  datasetId: string,
  coordinates: Coordinate[]
): Promise<void> {
  if (coordinates.length === 0) {
    await sql`
      UPDATE "Dataset"
      SET "spatialGeom" = NULL
      WHERE "id" = ${datasetId}
        AND "spatialGeom" IS NOT NULL
    `.execute(db);
    return;
  }

  const geoJson = JSON.stringify({
    type: 'MultiPoint',
    // GeoJSON uses [longitude, latitude], while the rest of this package keeps
    // coordinates as { lat, lon } for readability.
    coordinates: coordinates.map((point) => [point.lon, point.lat])
  });

  // Update only when the geometry differs to avoid needless GiST index writes.
  await sql`
    WITH input AS (
      SELECT ST_SetSRID(ST_GeomFromGeoJSON(${geoJson}), 4326) AS geom
    )
    UPDATE "Dataset"
    SET "spatialGeom" = input.geom
    FROM input
    WHERE "Dataset"."id" = ${datasetId}
      AND "Dataset"."spatialGeom" IS DISTINCT FROM input.geom
  `.execute(db);
}
