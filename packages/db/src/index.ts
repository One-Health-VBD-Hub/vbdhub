import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { DB } from './schema.js';

export type {
  DB,
  Datasetcategory as DatasetCategory,
  JsonObject,
  Sourcedb as SourceDb
} from './schema.js';

export type Database = Kysely<DB>;

export function createDatabase(connectionString = process.env.DATABASE_URL): Database {
  if (!connectionString) throw new Error('DATABASE_URL must be set to connect to PostgreSQL');

  const { types } = pg;
  const { DATE, TEXT, TIMESTAMP, TIMESTAMPTZ } = types.builtins;
  const pool = new pg.Pool({
    connectionString,
    enableChannelBinding: true,
    types: {
      getTypeParser(oid, format) {
        if (format !== 'binary') {
          // DATE is a calendar value. Existing TIMESTAMP values represent UTC.
          if (oid === DATE) return types.getTypeParser(TEXT);
          if (oid === TIMESTAMP) {
            const parseTimestamp = types.getTypeParser(TIMESTAMPTZ);
            return (value: string) => parseTimestamp(`${value}+00`);
          }
        }
        return types.getTypeParser(oid, format);
      }
    }
  });

  pool.on('error', (error) => console.error('PostgreSQL idle connection error', error));

  return new Kysely({ dialect: new PostgresDialect({ pool }) });
}
