import type { ColumnType } from 'kysely';

// Write UTC ISO strings so pg cannot serialize the timestamp in the process timezone.
export type UtcTimestamp = ColumnType<Date, string, string>;
