import { Client } from 'pg';

import { declaration, migration } from './Migrations';
import { PostgresDatabase } from './PostgresDatabase';
import { createEphemeralUrl } from './ephemeral';

/**
 * The schema in steps (ADR 209): a declaration only adds and runs once, a migration is dated, runs once and is never changed, a
 * destructive one runs only where the deployment allows it; a start that finds every step applied takes no lock.
 */
const THINGS = 'CREATE TABLE IF NOT EXISTS things (id TEXT PRIMARY KEY, name TEXT NOT NULL)';
const RELAX = 'ALTER TABLE things ALTER COLUMN name DROP NOT NULL';
const DROP_NAME = 'ALTER TABLE things DROP COLUMN name';

describe('Declarations and migrations (ADR 209)', () => {
  let url: string;
  const opened: PostgresDatabase[] = [];
  /** A process starting on the suite's database: its own pool, its own steps. */
  const start = async (keep: (database: PostgresDatabase) => void) => {
    const database = await PostgresDatabase.open(url);
    opened.push(database);
    keep(database);
    return database;
  };
  const steps = async () => {
    const client = new Client({ connectionString: url });
    await client.connect();
    try {
      const sql =
        "SELECT id, kind FROM architecture.schema_steps WHERE schema_name <> 'architecture' ORDER BY applied_at, id";
      return (await client.query(sql)).rows;
    } finally {
      await client.end();
    }
  };
  beforeEach(async () => {
    url = await createEphemeralUrl();
  });
  afterEach(async () => {
    await Promise.all(opened.splice(0).map(database => database.close()));
  });

  it('applies each step once, in the order kept, and nothing at the next start', async () => {
    const keep = (database: PostgresDatabase) => {
      database.declare('things', THINGS);
      database.migration('2026-12-22-things-without-a-name', 'things', RELAX);
    };
    const first = await start(keep);
    // The building blocks' own tables (the outbox, the inbox, the settings, the commands) are a declaration too, applied first.
    expect((await first.migrate()).applied).toEqual([
      expect.stringMatching(/^architecture:/),
      expect.stringMatching(/^things:/),
      '2026-12-22-things-without-a-name',
    ]);
    await first.run("INSERT INTO things (id) VALUES ('nameless')");

    const second = await start(keep);
    expect(await second.migrate()).toEqual({ applied: [], withheld: [] });
    expect((await steps()).map(row => row.kind).sort()).toEqual(['declaration', 'migration']);
  });

  it('takes no lock at a start that finds every step applied: a process serving goes on writing meanwhile', async () => {
    const keep = (database: PostgresDatabase) => database.declare('things', THINGS);
    await (await start(keep)).migrate();
    const serving = await start(keep);
    await serving.attach();

    // The process serving holds the write lock, as a long command does; another starts beside it.
    const tx = await serving.transaction();
    try {
      const starting = await start(keep);
      const migrated = await Promise.race([
        starting.migrate().then(() => 'started'),
        new Promise(resolve => setTimeout(() => resolve('waited for the lock'), 2000)),
      ]);
      expect(migrated).toBe('started');
    } finally {
      await tx.rollback();
    }
  });

  it('applies the new steps of the next version, and runs a changed declaration again, whole', async () => {
    await (await start(database => database.declare('things', THINGS))).migrate();

    const next = await start(database => {
      database.declare('things', `${THINGS}; ALTER TABLE things ADD COLUMN IF NOT EXISTS colour TEXT`);
      database.migration('2026-12-22-things-without-a-name', 'things', RELAX);
    });
    expect((await next.migrate()).applied).toHaveLength(2);
    await next.run("INSERT INTO things (id, colour) VALUES ('red', 'red')");
  });

  it('refuses to start with a migration changed after it was applied: a merged migration is never edited', async () => {
    await (
      await start(database => {
        database.declare('things', THINGS);
        database.migration('2026-12-22-things-without-a-name', 'things', RELAX);
      })
    ).migrate();

    const edited = await start(database => {
      database.declare('things', THINGS);
      database.migration('2026-12-22-things-without-a-name', 'things', `${RELAX}; SELECT 1`);
    });
    await expect(edited.migrate()).rejects.toThrow(/was changed after it was applied/);
  });

  it('withholds a destructive migration where the deployment does not allow it, and applies it where it does', async () => {
    const keep = (database: PostgresDatabase) => {
      database.declare('things', THINGS);
      database.migration('2026-12-22-things-forget-their-name', 'things', DROP_NAME, { destructive: true });
    };
    const withheld = await (await start(keep)).migrate();
    expect(withheld.withheld).toEqual(['2026-12-22-things-forget-their-name']);
    expect((await steps()).map(row => row.kind)).toEqual(['declaration']);
    // Withheld, it is said again at the next start, without a lock: everything else is applied.
    expect(await (await start(keep)).migrate()).toEqual({
      applied: [],
      withheld: ['2026-12-22-things-forget-their-name'],
    });

    const allowed = await (await start(keep)).migrate({ allowDestructive: true });
    expect(allowed).toEqual({ applied: ['2026-12-22-things-forget-their-name'], withheld: [] });
  });

  it('runs a destructive migration only once no other copy of the API serves (ADR 220)', async () => {
    const keep = (database: PostgresDatabase) => {
      database.declare('things', THINGS);
      database.migration('2026-12-22-things-forget-their-name', 'things', DROP_NAME, { destructive: true });
    };
    const before = (database: PostgresDatabase) => database.declare('things', THINGS);
    const old = await start(before);
    await old.migrate();
    // The old copy serves: its leadership's connection is open, as from its first jobs tick.
    const leadership = old.leadership();
    await leadership.leads();

    const updated = await start(keep);
    await expect(updated.migrate({ allowDestructive: true })).rejects.toThrow(
      /no other copy of the API serves, and 1 does/,
    );
    expect((await steps()).map(row => row.kind)).toEqual(['declaration']);

    await leadership.close();
    const again = await start(keep);
    expect(await again.migrate({ allowDestructive: true })).toEqual({
      applied: ['2026-12-22-things-forget-their-name'],
      withheld: [],
    });
  });

  it('applies the steps once when two processes start together on an empty database', async () => {
    const keep = (database: PostgresDatabase) => {
      database.declare('things', THINGS);
      database.migration('2026-12-22-things-without-a-name', 'things', RELAX);
    };
    const [a, b] = await Promise.all([start(keep), start(keep)]);
    const reports = await Promise.all([a.migrate(), b.migrate()]);
    expect(reports.flatMap(report => report.applied)).toHaveLength(3);
    expect(await steps()).toHaveLength(2);
  });
});

describe('What a declaration and a migration may hold (ADR 209)', () => {
  it('refuses a declaration that changes or removes what exists: that is a migration', () => {
    for (const sql of [
      RELAX,
      'DROP INDEX IF EXISTS things_by_name',
      'ALTER TABLE things RENAME COLUMN name TO title',
      'UPDATE things SET name = id',
      'DELETE FROM things',
      'ALTER TABLE things ALTER COLUMN name SET NOT NULL',
      'ALTER TABLE things ALTER COLUMN name TYPE INTEGER',
      'INSERT INTO things (id, name) SELECT id, id FROM others',
    ]) {
      expect(() => declaration('things', `${THINGS}; ${sql}`)).toThrow(/a declaration only adds/);
    }
  });

  it('keeps a declaration that only adds, whatever its comments, strings and foreign keys say', () => {
    expect(() =>
      declaration(
        'things',
        `${THINGS};
         -- a name may be dropped later
         ALTER TABLE things ADD COLUMN IF NOT EXISTS owner TEXT REFERENCES owners (id) ON DELETE CASCADE ON UPDATE CASCADE;
         ALTER TABLE things ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT 'DROP TABLE things';
         INSERT INTO counters (id, n) VALUES (1, 0) ON CONFLICT (id) DO UPDATE SET n = counters.n;
         CREATE INDEX IF NOT EXISTS things_by_owner ON things (owner)`,
      ),
    ).not.toThrow();
  });

  it('refuses a migration that loses data unless it says it is destructive, and an id that is not dated', () => {
    for (const sql of [
      DROP_NAME,
      'ALTER TABLE things DROP name',
      'DROP TABLE things',
      'TRUNCATE things',
      'DELETE FROM things',
    ]) {
      expect(() => migration('2026-12-22-forget', 'things', sql, false)).toThrow(/declare it destructive/);
      expect(() => migration('2026-12-22-forget', 'things', sql, true)).not.toThrow();
    }
    for (const sql of [
      RELAX,
      'DROP INDEX IF EXISTS x',
      'ALTER TABLE things DROP CONSTRAINT IF EXISTS x',
      'UPDATE things SET name = id',
    ]) {
      expect(() => migration('2026-12-22-change', 'things', sql, false)).not.toThrow();
    }
    expect(() => migration('relax-names', 'things', RELAX, false)).toThrow(/not a date/);
  });
});
