import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { createDatabase } from '@vbdhub/db';
import { sql } from 'kysely';
import { buildDatasetService } from '../../service2/dist/services/datasets/datasets.service.js';
import { buildSearchService } from '../../service2/dist/services/search/search.service.js';
import { upsertDatasetRow } from '../dist/jobs/shared/dataset.js';
import { upsertSpatialGeometry } from '../dist/jobs/shared/spatial.js';
import { createDatasetTaxaLinker } from '../dist/jobs/shared/taxonomy.js';

test('catalogue reads and sync writes work against the dbmate baseline', async (t) => {
  assert.equal(new URL(process.env.DATABASE_URL).pathname, '/vbdhub_cutover_validation');
  const db = createDatabase();
  const sourceKey = randomUUID();
  t.after(async () => {
    try {
      await db.deleteFrom('Dataset').where('sourceKey', '=', sourceKey).execute();
    } finally {
      await db.destroy();
    }
  });
  const metadata = {
    category: 'traits',
    title: 'Cutover mosquito observations',
    publishedAt: new Date('2026-08-18T00:30:00Z'),
    temporalStart: new Date('2025-07-10T00:00:00Z'),
    temporalEnd: new Date('2025-07-12T00:00:00Z'),
    raw: { sample: ['first', null] }
  };

  const { id } = await upsertDatasetRow(db, 'vectraits', sourceKey, metadata);
  assert.match(id, /^[a-z][a-z0-9]{23}$/);
  const readDataset = () =>
    db
      .selectFrom('Dataset')
      .select(['createdAt', 'updatedAt', 'raw', 'temporalStart', 'spatialGeom'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
  const initial = await readDataset();
  assert.deepEqual(initial.createdAt, initial.updatedAt);

  await setTimeout(5);
  const replay = await upsertDatasetRow(db, 'vectraits', sourceKey, {
    ...metadata,
    temporalStart: undefined,
    raw: { sample: ['updated'] }
  });
  const updated = await readDataset();
  assert.equal(replay.id, id);
  assert.deepEqual(updated.createdAt, initial.createdAt);
  assert.ok(updated.updatedAt > initial.updatedAt);
  assert.deepEqual(updated.raw, { sample: ['updated'] });
  assert.equal(updated.temporalStart, '2025-07-10');

  const point = { lat: 51.5, lon: -0.1 };
  await setTimeout(5);
  await upsertSpatialGeometry(db, id, [point]);
  const withGeometry = await readDataset();
  assert.ok(withGeometry.spatialGeom);
  assert.ok(withGeometry.updatedAt > updated.updatedAt);
  await upsertSpatialGeometry(db, id, [point]);
  assert.deepEqual((await readDataset()).updatedAt, withGeometry.updatedAt);
  await upsertSpatialGeometry(db, id, []);
  assert.equal((await readDataset()).spatialGeom, null);
  await upsertSpatialGeometry(db, id, [point]);

  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      names: [
        {
          name: 'Culex pipiens',
          results: [
            {
              dataSourceId: 11,
              sortScore: 1,
              taxonomicStatus: 'Accepted',
              currentRecordId: '202',
              currentCanonicalSimple: 'Culex pipiens',
              currentCanonicalFull: 'Culex pipiens',
              currentName: 'Culex pipiens',
              classificationPath: 'Culex|Culex pipiens',
              classificationRanks: 'genus|species',
              classificationIds: '201|202'
            }
          ]
        }
      ]
    })
  );
  const link = createDatasetTaxaLinker(db);
  assert.equal(await link(id, ['Culex pipiens']), 1);
  assert.equal(await link(id, ['Culex pipiens']), 1);
  assert.deepEqual(
    await db.selectFrom('DatasetTaxon').select('gbifTaxonId').where('datasetId', '=', id).execute(),
    [{ gbifTaxonId: 202 }]
  );

  const cache = new Map();
  const { getDatasetDetail } = buildDatasetService({ db, cache });
  const detail = await getDatasetDetail({ sourceKey, db: 'vectraits' });
  assert.equal(detail.publishedAt, '2026-08-18T00:30:00.000Z');
  assert.equal(detail.temporalStart, '2025-07-10');
  assert.equal(detail.temporalEnd, '2025-07-12');

  const { search } = buildSearchService({ db, cache });
  const input = {
    query: 'mosquito',
    queryMode: 'fulltext',
    sourceDb: ['vectraits'],
    category: ['traits'],
    geometry: 'POLYGON((-1 51, 1 51, 1 52, -1 52, -1 51))',
    taxonomyGbifIds: [201],
    publishedFrom: new Date('2026-08-18T00:00:00Z'),
    publishedTo: new Date('2026-08-18T00:00:00Z'),
    temporalFrom: new Date('2025-07-11T00:00:00Z'),
    temporalTo: new Date('2025-07-12T00:00:00Z'),
    page: 1,
    limit: 10
  };
  const results = await search(input);
  assert.equal(results.meta.total, 1);
  assert.deepEqual(
    results.items.map((item) => item.sourceKey),
    [sourceKey]
  );
  const exact = await search({ ...input, queryMode: 'exact', query: metadata.title.toUpperCase() });
  assert.equal(exact.items[0].sourceKey, sourceKey);
  const emptyPage = await search({ ...input, page: 2 });
  assert.equal(emptyPage.meta.total, 1);
  assert.deepEqual(emptyPage.items, []);

  const { rows } =
    await sql`select public.dataset_by_taxon(0, 0, 0, '{"taxonKey": "201"}') as tile`.execute(db);
  assert.ok(rows[0].tile.length > 0);
});

test('full-text search applies filters and counts across more than 50,000 matches', async (t) => {
  assert.equal(new URL(process.env.DATABASE_URL).pathname, '/vbdhub_cutover_validation');
  const db = createDatabase();
  const prefix = randomUUID() + '-';
  t.after(async () => {
    try {
      await db
        .deleteFrom('Dataset')
        .where('sourceKey', 'like', prefix + '%')
        .execute();
    } finally {
      await db.destroy();
    }
  });

  await sql`
    INSERT INTO "Dataset" ("id", "sourceDb", "sourceKey", "category", "title", "updatedAt")
    SELECT
      ${prefix} || n, 'hub', ${prefix} || n,
      (CASE WHEN n = 50002 THEN 'traits' ELSE 'abundance' END)::"DatasetCategory",
      'Capregression', CURRENT_TIMESTAMP
    FROM generate_series(1, 50002) AS n
  `.execute(db);

  const { search } = buildSearchService({ db, cache: new Map() });
  const input = {
    query: 'capregression',
    queryMode: 'fulltext',
    sourceDb: ['hub'],
    page: 1,
    limit: 1
  };
  const firstPage = await search(input);
  assert.equal(firstPage.meta.total, 50002);
  const secondPage = await search({ ...input, page: 2 });
  assert.equal(secondPage.meta.total, 50002);
  assert.notEqual(firstPage.items[0].id, secondPage.items[0].id);

  const filtered = await search({ ...input, category: ['traits'] });
  assert.equal(filtered.meta.total, 1);
  assert.equal(filtered.items[0].sourceKey, prefix + '50002');
});
