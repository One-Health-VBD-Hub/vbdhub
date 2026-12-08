import { createId } from '@paralleldrive/cuid2';
import type { Database, DB, JsonObject } from '@vbdhub/db';
import type { Insertable } from 'kysely';

type DatasetMetadata = Pick<
  Insertable<DB['Dataset']>,
  'category' | 'title' | 'description' | 'sourceUrl' | 'doi' | 'publisher' | 'license'
> & {
  publishedAt: Date | null;
  temporalStart?: Date | null;
  temporalEnd?: Date | null;
  raw: JsonObject;
};

export function upsertDatasetRow(
  db: Database,
  sourceDb: DB['Dataset']['sourceDb'],
  sourceKey: string,
  { publishedAt, temporalStart, temporalEnd, ...metadata }: DatasetMetadata
) {
  const values = {
    ...metadata,
    publishedAt: publishedAt?.toISOString() ?? null,
    ...(temporalStart !== undefined && {
      temporalStart: temporalStart?.toISOString().slice(0, 10) ?? null
    }),
    ...(temporalEnd !== undefined && {
      temporalEnd: temporalEnd?.toISOString().slice(0, 10) ?? null
    })
  };

  return db
    .insertInto('Dataset')
    .values({ ...values, id: createId(), sourceDb, sourceKey })
    .onConflict((oc) => oc.columns(['sourceDb', 'sourceKey']).doUpdateSet(values))
    .returning('id')
    .executeTakeFirstOrThrow();
}
