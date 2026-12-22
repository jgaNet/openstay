import { createHash } from 'crypto';

/**
 * What the schema is made of (ADR 207): the tables a context declares, and the migrations that change what exists.
 *
 * - A **declaration** says what must exist: `CREATE … IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, a seed row inserted `ON CONFLICT DO
 *   NOTHING`. It only adds, and it may run again: it runs once, and again only when its text changes.
 * - A **migration** changes what exists: relaxes or tightens a column, drops an index or a constraint, copies or rewrites rows. It has a
 *   dated id (`2026-12-22-what-it-does`), runs once, and is never changed once merged: its checksum is kept, and a process whose
 *   migration no longer matches it refuses to start.
 * - A migration that loses data or breaks the version still running (a table, a column or a schema dropped, a rename, a truncation, a
 *   deletion, a column's type changed) is **destructive**: it says so, and runs only where the deployment allows it
 *   (`ALLOW_DESTRUCTIVE_MIGRATIONS`), once a backup was taken. Elsewhere it is withheld, and the process starts without it.
 */
export type SchemaStep =
  | { kind: 'declaration'; id: string; schema: string; sql: string; checksum: string }
  | { kind: 'migration'; id: string; schema: string; sql: string; checksum: string; destructive: boolean };

/** The statements a declaration may not hold: anything that changes or removes what exists, or copies rows. */
const CHANGES_WHAT_EXISTS: [RegExp, string][] = [
  [/\bDROP\b/i, 'drops something'],
  [/\bRENAME\b/i, 'renames something'],
  [/\bTRUNCATE\b/i, 'empties a table'],
  [/\bDELETE\s+FROM\b/i, 'deletes rows'],
  [/(?<!\b(?:DO|ON)\s+)\bUPDATE\s+(?!SET\b)/i, 'rewrites rows'],
  [/\bSET\s+NOT\s+NULL\b/i, 'tightens a column'],
  [/\bALTER\s+COLUMN\s+\S+\s+(?:SET\s+DATA\s+)?TYPE\b/i, "changes a column's type"],
  [/\bINSERT\s+INTO\b[^;]*\bSELECT\b/i, 'copies rows'],
];

/** The statements that make a migration destructive. */
const LOSES_DATA: RegExp[] = [
  /\bDROP\s+(?!CONSTRAINT\b|NOT\s+NULL\b|DEFAULT\b|INDEX\b|IDENTITY\b|EXPRESSION\b)/i,
  /\bRENAME\b/i,
  /\bTRUNCATE\b/i,
  /\bDELETE\s+FROM\b/i,
  /\bALTER\s+COLUMN\s+\S+\s+(?:SET\s+DATA\s+)?TYPE\b/i,
];

const MIGRATION_ID = /^\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The SQL without its comments and the text of its quoted strings, so that a word in either is not read as a statement. */
function code(sql: string): string {
  return sql
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:[^']|'')*'/g, "''");
}

export function checksumOf(sql: string): string {
  return createHash('sha256').update(sql).digest('hex');
}

/** A declaration of `sql` in `schema`; throws, a programming error, if it changes or removes what exists. */
export function declaration(schema: string, sql: string): SchemaStep {
  const statements = code(sql).split(';');
  for (const [pattern, what] of CHANGES_WHAT_EXISTS) {
    const statement = statements.find(each => pattern.test(each));
    if (statement) {
      throw new Error(
        `A declaration of the ${schema} schema ${what}: ${statement.trim().replace(/\s+/g, ' ').slice(0, 160)} — ` +
          'a declaration only adds; anything that changes what exists is a dated migration (ADR 207)',
      );
    }
  }
  const checksum = checksumOf(sql);
  return { kind: 'declaration', id: `${schema}:${checksum}`, schema, sql, checksum };
}

/**
 * A migration `id` of `sql` in `schema`; throws, a programming error, on an id that is not dated, or on a migration that loses data
 * and does not say it is destructive.
 */
export function migration(id: string, schema: string, sql: string, destructive: boolean): SchemaStep {
  if (!MIGRATION_ID.test(id)) {
    throw new Error(
      `The migration id ${id} is not a date followed by what it does, as 2026-12-22-drop-an-index (ADR 207)`,
    );
  }
  if (!destructive && LOSES_DATA.some(pattern => pattern.test(code(sql)))) {
    throw new Error(
      `The migration ${id} loses data or breaks the version still running: declare it destructive (ADR 207)`,
    );
  }
  return { kind: 'migration', id, schema, sql, checksum: checksumOf(sql), destructive };
}
