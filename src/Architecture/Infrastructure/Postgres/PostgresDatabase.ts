import { AsyncLocalStorage } from 'node:async_hooks';
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'crypto';
import { Pool, PoolClient, QueryResult, types } from 'pg';
import { ConcurrencyConflictException } from '@Architecture/Domain';

import { declaration, migration, SchemaStep } from './Migrations';
import { PostgresLeadership, SERVING_CONNECTION } from './PostgresLeadership';
import { PostgresWakeUps, WAKE_CHANNEL } from './PostgresWakeUps';

// COUNT and SUM are int8 in PostgreSQL: read them as numbers, as SQLite did. Every value the
// application stores is far below 2^53.
types.setTypeParser(20, value => Number(value));

/**
 * The key of the advisory lock every write transaction holds (docs/adr/0044): one writer at a time,
 * across every process that shares the database. It is what the single write turn of one process
 * becomes when there are several.
 */
const WRITE_LOCK = 7101;

/**
 * Opens a write transaction and takes the write lock in one round trip, so that no other statement on the connection runs
 * between the two. The relay's statements share the connection outside any write turn (PostgresOutbox): one that ran in the gap
 * would hold its rows in a transaction still waiting for the lock, while the process holding the lock waits for those rows — a
 * deadlock PostgreSQL resolves by killing one of them (ADR 123).
 */
const BEGIN_WITH_WRITE_LOCK = `BEGIN; SELECT pg_advisory_xact_lock(${WRITE_LOCK})`;

/**
 * How write transactions keep out of each other's way (ADR 217):
 * - `global`, the default: one at a time, under the write turn of the process and the lock 7101 for all processes (ADR 44);
 * - `resources`: side by side, each locking the resources it reads a rule from or writes (`lock()`), the aggregates their versions.
 */
export type WriteLocks = 'global' | 'resources';

/** The class of the advisory locks on resources: two-key locks, apart from the one-key locks 7101 and 7102. */
const RESOURCE_LOCKS = 7103;

/**
 * The errors a transaction meets because another one ran beside it: a deadlock, a serialization failure, and a unique key the
 * other one wrote first after both had seen it free. Lost, and run again from a fresh read (CONC-OPTIMISTIC, ADR 217).
 */
const RACES = new Set(['40P01', '40001', '23505']);

const ARCHITECTURE_SCHEMA = 'architecture';

/** What was applied to the schema, and when (ADR 209): one row per declaration, by its schema and checksum, and per migration. */
const SCHEMA_STEPS_DDL = `
  CREATE SCHEMA IF NOT EXISTS ${ARCHITECTURE_SCHEMA};
  CREATE TABLE IF NOT EXISTS ${ARCHITECTURE_SCHEMA}.schema_steps (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    schema_name TEXT NOT NULL,
    checksum TEXT NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
`;

/** What `migrate()` did: the steps it applied, and the destructive migrations it withheld (ADR 209). */
export interface MigrationReport {
  applied: string[];
  withheld: string[];
}

const ARCHITECTURE_DDL = `
  CREATE TABLE IF NOT EXISTS outbox (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK (status IN ('staged', 'pending')),
    name TEXT NOT NULL,
    payload TEXT NOT NULL
  );
  ALTER TABLE outbox ADD COLUMN IF NOT EXISTS claimed_by TEXT;
  ALTER TABLE outbox ADD COLUMN IF NOT EXISTS claimed_until TIMESTAMPTZ;
  CREATE TABLE IF NOT EXISTS inbox (
    subscriber TEXT NOT NULL,
    message_id TEXT NOT NULL,
    PRIMARY KEY (subscriber, message_id)
  );
  CREATE TABLE IF NOT EXISTS settings (
    name TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS commands (
    seq BIGSERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    payload BYTEA NOT NULL,
    trace_id TEXT NOT NULL,
    auth TEXT NOT NULL,
    claimed_by TEXT NOT NULL,
    claimed_until TIMESTAMPTZ NOT NULL
  );
`;

/** A `?` outside a quoted string or identifier becomes `$n`, so the adapters keep their SQL as written. */
export function toPositional(sql: string): string {
  let out = '';
  let index = 0;
  let quote: string | null = null;
  for (const character of sql) {
    if (quote) {
      if (character === quote) quote = null;
      out += character;
    } else if (character === "'" || character === '"') {
      quote = character;
      out += character;
    } else if (character === '?') {
      out += `$${++index}`;
    } else {
      out += character;
    }
  }
  return out;
}

/** A schema or table name as PostgreSQL reads it, quoted. */
export function identifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

/** How many connections a process opens at most, when `open()` is not told: one transaction at a time, and the reads beside it. */
export const POOL_SIZE = 10;

/** The connection a transaction holds, and whether it still does: a task started inside it and run after it ends finds it closed. */
interface Scope {
  readonly client: PoolClient;
  open: boolean;
}

/** An error the driver raises for a connection it lost, as opposed to a statement PostgreSQL refused (which carries a SQLSTATE). */
function lostConnection(error: unknown): boolean {
  return typeof (error as { code?: unknown } | null)?.code !== 'string';
}

/**
 * A transaction on a connection of its own, taken from the pool and given back when it ends (ADR 204). The statements of the
 * transaction run on that connection when they run `within()` it: the unit of work runs the use case and its steps there. A
 * connection that failed is not given back to the pool to serve another request: it is destroyed.
 */
/**
 * What the database tells whoever watches it (ADR 211): how long a write transaction waited for its connection and the write lock,
 * and how long it then held them. Nothing of what it read or wrote.
 */
export interface DatabaseObserver {
  transactionBegan(waitedSeconds: number): void;
  transactionEnded(heldSeconds: number, outcome: 'committed' | 'rolled back'): void;
}

export class PostgresTransaction {
  readonly #scope: Scope;
  readonly #began = performance.now();

  constructor(
    client: PoolClient,
    private readonly storage: AsyncLocalStorage<Scope>,
    private readonly observer: DatabaseObserver | null = null,
  ) {
    this.#scope = { client, open: true };
  }

  /** Runs `work` so that every statement it makes through the database runs in this transaction. */
  within<T>(work: () => Promise<T>): Promise<T> {
    return this.storage.run(this.#scope, work);
  }

  /** Commits. A failed commit keeps the transaction, so that the rollback the caller then makes ends it. */
  async commit(): Promise<void> {
    await this.#scope.client.query('COMMIT');
    this.#end(undefined, 'committed');
  }

  /** Rolls back and gives the connection back; a connection that cannot roll back is destroyed, which rolls it back too. */
  async rollback(): Promise<void> {
    if (!this.#scope.open) return;
    try {
      await this.#scope.client.query('ROLLBACK');
      this.#end();
    } catch (error) {
      this.#end(error);
    }
  }

  #end(error?: unknown, outcome: 'committed' | 'rolled back' = 'rolled back'): void {
    if (!this.#scope.open) return;
    this.#scope.open = false;
    this.observer?.transactionEnded((performance.now() - this.#began) / 1000, outcome);
    this.#scope.client.release(error instanceof Error ? error : error === undefined ? undefined : true);
  }
}

/**
 * The PostgreSQL database the application keeps what it knows in (docs/adr/0044-the-state-is-kept-in-postgresql.md).
 *
 * A pool of connections (ADR 204). A write transaction holds a connection of its own, from `transaction()` to its commit or
 * rollback, and the statements made within it run there; every other statement takes a connection of the pool for itself, in
 * autocommit, and gives it back: a read beside a transaction sees what is committed, never what that transaction has not, and a
 * statement that fails beside it fails alone. Write transactions still run one at a time: the write turn of this process
 * (`acquire()`), and the database's advisory lock (`WRITE_LOCK`) each takes, for the processes sharing the database.
 * `autonomous()` writes outside the write turn and outside any transaction, even when called within one (ADR 159): the counters a
 * refusal must not undo.
 *
 * Each context declares its tables in its own schema (`declare(schema, ddl)`); the building blocks'
 * own tables (the outbox, the inbox, the settings, the commands) are in the `architecture` schema. Adapters write
 * unqualified table names, and `migrate()` puts every declared schema on each connection's search path.
 * Table names are therefore unique across the contexts.
 */
export class PostgresDatabase {
  readonly #pool: Pool;
  readonly #url: string;
  /** Who this process is to the other processes on the database: the outbox entries it claims carry it (ADR 184). */
  readonly instance: string = randomUUID();

  /** The transaction a statement is made within, if any (ADR 204). */
  readonly #scope = new AsyncLocalStorage<Scope>();
  /** The search path each connection has been given, so that a connection opened before `migrate()` is given it at its next use. */
  readonly #paths = new WeakMap<PoolClient, string>();
  /** The connections already listened to for the error a lost connection emits while it is held. */
  readonly #listened = new WeakSet<PoolClient>();
  #searchPath = '';
  #turn: Promise<void> = Promise.resolve();
  #steps: SchemaStep[] = [];
  #closed = false;
  /** How write transactions keep out of each other's way (ADR 217). */
  readonly writeLocks: WriteLocks;

  private constructor(pool: Pool, url: string, writeLocks: WriteLocks) {
    this.#pool = pool;
    this.#url = url;
    this.writeLocks = writeLocks;
    this.declare(ARCHITECTURE_SCHEMA, ARCHITECTURE_DDL);
  }

  /**
   * Connects to the database at `url`, with at most `poolSize` connections. Its tables are made by `migrate()`, once every adapter
   * has declared its own. A database that cannot be reached is refused here, at the start.
   */
  static async open(
    url: string,
    { poolSize = POOL_SIZE, writeLocks = 'global' }: { poolSize?: number; writeLocks?: WriteLocks } = {},
  ): Promise<PostgresDatabase> {
    const pool = new Pool({ connectionString: url, max: poolSize });
    // A connection lost while idle in the pool is emitted on the pool: without a listener the process would crash on it. The pool
    // drops it; the statements in flight on it fail, and their callers report it.
    pool.on('error', () => undefined);
    try {
      const client = await pool.connect();
      client.release();
    } catch (error) {
      await pool.end().catch(() => undefined);
      throw error;
    }
    return new PostgresDatabase(pool, url, writeLocks);
  }

  /**
   * Keeps `ddl` to run in `schema` when the database is migrated: what must exist, and only adds (ADR 209). An adapter declares its
   * tables in its constructor, so the same DDL may be declared twice (two adapters over one table): it is kept once. A declaration
   * that changes or removes what exists is refused here, at the start: it is a migration.
   */
  declare(schema: string, ddl: string): void {
    this.#keep(declaration(schema, ddl));
  }

  /**
   * Keeps the migration `id` of `schema` (ADR 209): `sql` runs once, in the order the steps were kept, and is never changed once
   * merged. One that loses data says it is `destructive`, and runs only where `migrate()` is allowed to run one.
   */
  migration(id: string, schema: string, sql: string, { destructive = false }: { destructive?: boolean } = {}): void {
    this.#keep(migration(id, schema, sql, destructive));
  }

  #keep(step: SchemaStep): void {
    const kept = this.#steps.find(each => each.id === step.id);
    if (kept && kept.checksum !== step.checksum)
      throw new Error(`The migration ${step.id} is kept twice, with two texts`);
    if (!kept) this.#steps.push(step);
  }

  get #schemas(): string[] {
    return [...new Set(this.#steps.map(each => each.schema))];
  }

  /**
   * Applies the steps not applied yet, in the order they were kept, in one transaction under the advisory lock, so that two
   * processes starting together apply each once (ADR 209). When every step was applied already, nothing runs and no lock is taken:
   * a process starting beside another that is serving holds no lock its writes wait for. A migration changed after it was applied is
   * refused, and the process with it. A destructive migration runs only when `allowDestructive`; otherwise it is withheld, and
   * reported. Then every connection's search path holds every declared schema.
   */
  async migrate({ allowDestructive = false }: { allowDestructive?: boolean } = {}): Promise<MigrationReport> {
    const runs = (step: SchemaStep) => step.kind === 'declaration' || !step.destructive || allowDestructive;
    const withheld = (applied: Map<string, string>) =>
      this.#steps.filter(step => !runs(step) && !applied.has(step.id)).map(step => step.id);

    const before = await this.#applied(this.#pool);
    if (before && this.#steps.every(step => before.has(step.id) || !runs(step))) {
      this.#searchPath = this.#schemas.map(identifier).join(', ');
      return { applied: [], withheld: withheld(before) };
    }

    const release = await this.#takeTurn();
    try {
      const schemas = this.#schemas;
      const client = await this.#connect();
      const applied: string[] = [];
      let recorded: Map<string, string>;
      try {
        await client.query(BEGIN_WITH_WRITE_LOCK);
        await client.query(SCHEMA_STEPS_DDL);
        recorded = (await this.#applied(client))!;
        for (const schema of schemas) {
          await client.query(`CREATE SCHEMA IF NOT EXISTS ${identifier(schema)}`);
        }
        const destructive = this.#steps.filter(
          step => step.kind === 'migration' && step.destructive && runs(step) && !recorded.has(step.id),
        );
        if (destructive.length > 0)
          await refuseBesideServingCopies(
            client,
            destructive.map(step => step.id),
          );
        for (const step of this.#steps) {
          if (recorded.has(step.id) || !runs(step)) continue;
          const path = [step.schema, ...schemas.filter(each => each !== step.schema)].map(identifier).join(', ');
          await client.query(`SET LOCAL search_path TO ${path}`);
          await client.query(step.sql);
          await client.query(
            `INSERT INTO ${ARCHITECTURE_SCHEMA}.schema_steps (id, kind, schema_name, checksum) VALUES ($1, $2, $3, $4)`,
            [step.id, step.kind, step.schema, step.checksum],
          );
          applied.push(step.id);
        }
        await client.query('COMMIT');
        client.release();
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        client.release(true);
        throw error;
      }
      this.#searchPath = schemas.map(identifier).join(', ');
      return { applied, withheld: withheld(recorded) };
    } finally {
      release();
    }
  }

  /**
   * The steps applied to the database, by id, with their checksum; none when the database was never migrated. Throws, refusing the
   * start, when a migration kept here differs from the one applied under its id.
   */
  async #applied(on: Pick<Pool, 'query'>): Promise<Map<string, string> | null> {
    const { rows: exists } = await on.query(
      `SELECT to_regclass('${ARCHITECTURE_SCHEMA}.schema_steps') IS NOT NULL AS yes`,
    );
    if (!exists[0].yes) return null;
    const { rows } = await on.query<{ id: string; checksum: string }>(
      `SELECT id, checksum FROM ${ARCHITECTURE_SCHEMA}.schema_steps`,
    );
    const applied = new Map(rows.map(row => [row.id, row.checksum]));
    for (const step of this.#steps) {
      const checksum = applied.get(step.id);
      if (step.kind === 'migration' && checksum !== undefined && checksum !== step.checksum) {
        throw new Error(
          `The migration ${step.id} was changed after it was applied: a merged migration is never changed (ADR 209)`,
        );
      }
    }
    return applied;
  }

  /**
   * Uses the declared schemas as `migrate()` leaves them, without creating anything (ADR 158): every connection's search path
   * holds every declared schema. For a process that finds the tables another one made (the STDIO entry).
   */
  async attach(): Promise<void> {
    this.#searchPath = this.#schemas.map(identifier).join(', ');
  }

  /**
   * The write turn: resolves, with the function that ends it, once every earlier turn has ended. With locks on resources there
   * is no turn: it resolves at once (ADR 217).
   */
  acquire(): Promise<() => void> {
    if (this.writeLocks === 'resources') return Promise.resolve(() => undefined);
    return this.#takeTurn();
  }

  /** The turn itself, whatever the locks: what the schema's steps take (`migrate()`), one process at a time. */
  #takeTurn(): Promise<() => void> {
    let release!: () => void;
    const held = new Promise<void>(resolve => (release = resolve));
    const turn = this.#turn.then(() => release);
    this.#turn = this.#turn.then(() => held);
    return turn;
  }

  /** Runs `work` in its own write turn, outside any transaction: one autocommit statement or a few. */
  async exclusive<T>(work: () => Promise<T>): Promise<T> {
    if (this.writeLocks === 'resources') return work();
    const release = await this.acquire();
    try {
      return await work();
    } finally {
      release();
    }
  }

  /**
   * Opens a transaction on a connection of its own, and takes the database's write lock for it (ADR 204). The caller holds the
   * write turn, runs the transaction's statements `within()` it, and ends it with `commit()` or `rollback()`.
   */
  async transaction(): Promise<PostgresTransaction> {
    const asked = performance.now();
    const client = await this.#connect();
    try {
      await client.query(this.writeLocks === 'global' ? BEGIN_WITH_WRITE_LOCK : 'BEGIN');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      client.release(true);
      throw error;
    }
    this.#observer?.transactionBegan((performance.now() - asked) / 1000);
    return new PostgresTransaction(client, this.#scope, this.#observer);
  }

  #observer: DatabaseObserver | null = null;

  /** Tells `observer` how long each write transaction waited and was held from now on (ADR 211). */
  observe(observer: DatabaseObserver): void {
    this.#observer = observer;
  }

  /** Whether the statement made now is within a transaction: the outbox stages what it stores while it is. */
  get inTransaction(): boolean {
    return this.#scope.getStore()?.open === true;
  }

  /** The first row of `sql`, or undefined. `?` are the parameters, in order. */
  async get<R>(sql: string, ...params: unknown[]): Promise<R | undefined> {
    const { rows } = await this.#query(toPositional(sql), params);
    return rows[0] as R | undefined;
  }

  /** Every row of `sql`. */
  async all<R>(sql: string, ...params: unknown[]): Promise<R[]> {
    const { rows } = await this.#query(toPositional(sql), params);
    return rows as R[];
  }

  /** Runs `sql` and resolves to the number of rows it changed. */
  async run(sql: string, ...params: unknown[]): Promise<number> {
    const { rowCount } = await this.#query(toPositional(sql), params);
    return rowCount ?? 0;
  }

  /** Several statements, with no parameters. */
  async exec(sql: string): Promise<void> {
    await this.#query(sql, []);
  }

  /**
   * A value the database keeps for the application, made once with `make()` and the same ever
   * after, across restarts and across processes: how a signing key outlives the process that made it.
   * The first writer wins; every caller then reads the stored value.
   */
  async setting(name: string, make: () => string): Promise<string> {
    const existing = await this.get<{ value: string }>('SELECT value FROM settings WHERE name = ?', name);
    if (existing) return existing.value;

    await this.run('INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO NOTHING', name, make());
    const stored = await this.get<{ value: string }>('SELECT value FROM settings WHERE name = ?', name);
    return stored!.value;
  }

  /**
   * Runs `sql` on a connection of the pool, outside the write turn and outside any transaction — even when called within one —
   * and commits it at once (ADR 159): for a count that must outlive the transaction of the request that makes it — an attempt at a
   * secret refused, whose command rolls back — and for a count made on every request, which must neither join another request's
   * transaction nor wait for its write turn. One statement, atomic on its own (an `INSERT … ON CONFLICT … DO UPDATE … RETURNING`):
   * it takes no write lock, so its statements touch only tables nothing writes in a transaction. Resolves to the rows it returns.
   */
  async autonomous<R>(sql: string, ...params: unknown[]): Promise<R[]> {
    const { rows } = await this.#autocommit(toPositional(sql), params);
    return rows as R[];
  }

  /**
   * Which one of the processes sharing this database leads (docs/adr/0182), on a connection of its own: the sweeps and the sending of
   * the owed notices run where it answers true.
   */
  leadership(): PostgresLeadership {
    return new PostgresLeadership(this.#url);
  }

  /**
   * How the processes sharing this database wake each other (ADR 221): a connection of its own that listens, and a wake-up sent as
   * one `pg_notify` on the database's connection without a transaction.
   */
  wakeUps(): PostgresWakeUps {
    return new PostgresWakeUps(this.#url, this.instance, payload =>
      this.autonomous('SELECT pg_notify(?, ?)', WAKE_CHANNEL, payload),
    );
  }

  /** How many connections the pool holds, and how many of them wait idle: what a transaction that ended gave back. */
  get connections(): { total: number; idle: number; waiting: number } {
    return { total: this.#pool.totalCount, idle: this.#pool.idleCount, waiting: this.#pool.waitingCount };
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    await this.#pool.end();
  }

  /**
   * Locks `resources` until the end of the transaction it is called in (ADR 217): a transaction that locks one of them waits for
   * the one that holds it to end. The names are locked in their order, so two transactions that lock the same ones do not wait for
   * each other in a circle. Outside a transaction there is nothing to hold them for: it does nothing. Under the global lock it takes
   * them too, so the same code runs in both ways.
   */
  async lock(...resources: string[]): Promise<void> {
    const scope = this.#scope.getStore();
    if (!scope?.open) return;
    for (const resource of [...new Set(resources)].sort()) {
      await this.#query(`SELECT pg_advisory_xact_lock(${RESOURCE_LOCKS}, hashtext($1))`, [resource]);
    }
  }

  /**
   * A statement within the transaction it is made in, or on a connection of its own otherwise. Within a transaction, a deadlock or
   * a serialization failure is the transaction losing a race to another one: it is answered as the conflict it is, so the command
   * is run again from a fresh read (CONC-OPTIMISTIC, ADR 217).
   */
  async #query(sql: string, params: unknown[]): Promise<QueryResult> {
    const scope = this.#scope.getStore();
    if (!scope?.open) return this.#autocommit(sql, params);
    try {
      return await scope.client.query(sql, params);
    } catch (error) {
      const code = (error as { code?: string }).code;
      // The code stays on it: an adapter that answers a race of its own (a unique key it knows) still reads it.
      if (code && RACES.has(code))
        throw Object.assign(
          new ConcurrencyConflictException('Architecture', 'The transaction lost a race to another one', { code }),
          { code },
        );
      throw error;
    }
  }

  /** A statement on a connection of the pool, in autocommit; a connection lost on it is destroyed rather than given back. */
  async #autocommit(sql: string, params: unknown[]): Promise<QueryResult> {
    const client = await this.#connect();
    try {
      const result = await client.query(sql, params);
      client.release();
      return result;
    } catch (error) {
      client.release(lostConnection(error) ? true : undefined);
      throw error;
    }
  }

  /** A connection of the pool, with the declared schemas on its search path. */
  async #connect(): Promise<PoolClient> {
    if (this.#closed) throw new Error('The database is closed');
    const client = await this.#pool.connect();
    // A connection lost while a transaction or a statement holds it emits an error on it: without a listener the process would
    // crash on it. The statement in flight fails with it, and the connection is destroyed when it is given back.
    if (!this.#listened.has(client)) {
      client.on('error', () => undefined);
      this.#listened.add(client);
    }
    const path = this.#searchPath;
    if (path && this.#paths.get(client) !== path) {
      try {
        await client.query(`SET search_path TO ${path}`);
        this.#paths.set(client, path);
      } catch (error) {
        client.release(true);
        throw error;
      }
    }
    return client;
  }
}

/**
 * A destructive migration runs only when no other copy of the API is serving (ADR 220): a rolling update keeps the old copies serving
 * while the new one migrates, and an old copy must never read a table the migration drops or renames. A copy serves from its first
 * jobs tick, on its leadership's connection; one that is starting holds none. Refused, the new copy does not start, and the old ones
 * keep serving: the deploy of a destructive migration stops every copy first (deployments/k8s/README.md).
 */
async function refuseBesideServingCopies(client: PoolClient, steps: string[]): Promise<void> {
  const { rows } = await client.query<{ serving: string }>(
    `SELECT count(*) AS serving FROM pg_stat_activity WHERE datname = current_database() AND application_name = $1`,
    [SERVING_CONNECTION],
  );
  const serving = Number(rows[0]?.serving ?? 0);
  if (serving > 0) {
    throw new Error(
      `The destructive migrations ${steps.join(', ')} run only when no other copy of the API serves, and ${serving} does: stop them first`,
    );
  }
}
