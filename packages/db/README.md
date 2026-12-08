# @vbdhub/db

Kysely and `pg` for the Fastify API and sync jobs. The API creates one pool through `createDatabase()`. Each sync job closes its pool with `db.destroy()` when it finishes.

## Change the schema

Use a direct PostgreSQL URL for migration commands. Export `DATABASE_URL` or set it in `packages/db/.env`. Fresh databases need PostGIS available on the server and a migration role that can enable it.

```bash
pnpm db:new add_dataset_field
# Write the SQL in the new file under packages/db/migrations.
pnpm db:sync
pnpm db:status
```

`db:sync` applies pending migrations and regenerates `src/schema.ts`. Commit the SQL and generated type changes together. Application builds use the committed types. CI replays migrations on an empty PostgreSQL database and checks the types with `pnpm db:generate --verify`.

Codegen includes new tables in `public` automatically. PostgreSQL manages `createdAt` and `updatedAt` as `timestamptz`. For columns that still use timestamps without a timezone, write UTC ISO strings. Both timestamp types read as JavaScript `Date` values.

Run `pnpm db:migrate` once per release from the migration step. Application startup only opens the pool.

## Adopt dbmate on an existing Prisma database

1. Apply the baseline to an empty test database. Compare its schema-only dump against the target using the same `pg_dump` version and `--no-owner --no-privileges` for both. Exclude `public._prisma_migrations` and `public.schema_migrations`. Ignore Neon’s internal `pg_attver` column metadata. Expect differences in the `createdAt` and `updatedAt` types and defaults, the update triggers, and the `public.set_updated_at()` function. Resolve other differences in the application schema, including the PostGIS index and tile function, before proceeding. Verify that existing timestamp values represent UTC before conversion.
2. With the direct URL for the verified target in `DATABASE_URL`, register the baseline:

   ```bash
   psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f packages/db/baseline-existing.sql
   pnpm db:status --exit-code
   ```

   The registration checks the applied Prisma migration history, converts the legacy timestamps to `timestamptz` using UTC, installs the defaults and triggers, and records the baseline version in one transaction. The original Prisma migration ledger stays in the database. Compare the schema dumps again to confirm the timestamp definitions now match.
3. Deploy the API and sync jobs and verify search, dataset detail, a sync rerun, and a Martin tile. At this cutover, the previous application version can be redeployed against the same schema.
