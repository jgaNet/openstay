import { randomBytes } from 'node:crypto';
import pg from 'pg';

// A BIGINT (a millisecond timestamp, a counter) is a number to the application, as it was on SQLite: the driver
// would return it as a string otherwise. Every value the application stores fits in a safe integer.
pg.types.setTypeParser(pg.types.builtins.INT8, value => Number(value));

/**
 * The application's PostgreSQL database (ADR 44), reached at DATABASE_URL. The connections come from a pool; a
 * transaction holds one of them for its whole length.
 *
 * One transaction is open per process at a time: `begin()` queues a transaction behind any that began before it.
 * Every write transaction also takes one advisory lock for its whole length, so that transactions on two servers
 * sharing the database run one after another too, as `BEGIN IMMEDIATE` made them on SQLite. A query made while a
 * transaction is open runs in it, and one made otherwise runs on the pool, each on its own statement.
 *
 * The schema is declared, not run: each adapter declares the statements that make its tables, in its constructor,
 * and they run once, in order, under the same lock, before the first query (or at `prepare()`, which the bootstrap
 * calls at start so a server on an empty database is ready when it serves). Every statement is idempotent.
 */
export class PostgresDatabase {
  static #shared: PostgresDatabase | undefined;

  /** The database the application runs on: DATABASE_URL, opened the first time it is asked for. */
  static get shared(): PostgresDatabase {
    PostgresDatabase.#shared ??= new PostgresDatabase(requireDatabaseUrl);
    return PostgresDatabase.#shared;
  }

  #url: () => string;
  #pool: pg.Pool | undefined;
  #closed = false;
  #client: pg.PoolClient | undefined;
  #release: (() => void) | undefined;
  #queue: Promise<void> = Promise.resolve();
  #declared: string[] = [];
  #migrated: Promise<void> = Promise.resolve();

  /** The URL is read when the first connection is made, so that a module may build an adapter before the database is named. */
  constructor(url: string | (() => string)) {
    this.#url = typeof url === 'string' ? () => url : url;
    this.declare(
      'CREATE SCHEMA IF NOT EXISTS architecture',
      'CREATE TABLE IF NOT EXISTS architecture.outbox (id TEXT PRIMARY KEY, seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE, name TEXT NOT NULL, payload TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS architecture.inbox (subscriber TEXT NOT NULL, message_id TEXT NOT NULL, PRIMARY KEY (subscriber, message_id))',
      'CREATE TABLE IF NOT EXISTS architecture.secrets (name TEXT PRIMARY KEY, value TEXT NOT NULL)',
    );
  }

  /** The connection pool, made at the first query. */
  get pool(): pg.Pool {
    if (this.#closed) throw new Error('The database is closed: the application has stopped');
    this.#pool ??= new pg.Pool({ connectionString: this.#url(), max: 10 });
    return this.#pool;
  }

  /** Whether a transaction is open: what it wrote is not yet committed. */
  get inTransaction(): boolean {
    return this.#client !== undefined;
  }

  /** Statements that make the schema, run once, in order, before the first query. A later call adds to them. */
  declare(...statements: string[]): void {
    this.#declared.push(...statements);
  }

  /** Makes the declared schema exist, once: a server started on an empty database prepares it here. */
  prepare(): Promise<void> {
    if (this.#declared.length > 0) this.#migrated = this.#migrated.then(() => this.#migrate());
    return this.#migrated;
  }

  async #migrate(): Promise<void> {
    if (this.#declared.length === 0) return;
    const statements = this.#declared.slice();
    const client = await this.pool.connect();
    let broken = false;
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [TRANSACTION_LOCK]);
      for (const statement of statements) await client.query(statement);
      await client.query('COMMIT');
    } catch (error) {
      broken = true;
      throw error;
    } finally {
      if (broken) await client.query('ROLLBACK').catch(() => undefined);
      client.release(broken);
    }
    this.#declared.splice(0, statements.length);
  }

  /** Runs one statement: in the open transaction if there is one, on the pool otherwise. */
  async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<R>> {
    if (!this.#client) await this.prepare();
    const runner: Pick<pg.Pool, 'query'> = this.#client ?? this.pool;
    const result = await runner.query(sql, params);
    return { rows: result.rows as R[], rowCount: result.rowCount ?? 0 };
  }

  /**
   * Runs one statement on the pool, outside the transaction open in this process, and commits it on its own. For a
   * record that must outlive the transaction it is written during (an operation's outcome, kept when the command is
   * refused and rolled back), and is never part of that transaction's atomicity.
   */
  async queryStandalone<R = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<R>> {
    await this.prepare();
    const result = await this.pool.query(sql, params);
    return { rows: result.rows as R[], rowCount: result.rowCount ?? 0 };
  }

  /** Opens a transaction once every transaction that began before it has ended, and once the schema exists. */
  async begin(): Promise<void> {
    await this.prepare();
    const previous = this.#queue;
    let release!: () => void;
    this.#queue = new Promise<void>(resolve => (release = resolve));
    await previous;

    let client: pg.PoolClient | undefined;
    try {
      client = await this.pool.connect();
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [TRANSACTION_LOCK]);
    } catch (error) {
      client?.release(true);
      release();
      throw error;
    }
    this.#client = client;
    this.#release = release;
  }

  /** Commits the open transaction. A commit that fails ends it, rolled back, and the connection is discarded. */
  async commit(): Promise<void> {
    const client = this.#client;
    if (!client) throw new Error('No active transaction to commit');
    try {
      await client.query('COMMIT');
    } catch (error) {
      this.#end(client, true);
      throw error;
    }
    this.#end(client, false);
  }

  /** Rolls the open transaction back, if there is one. */
  async rollback(): Promise<void> {
    const client = this.#client;
    if (!client) return;
    try {
      await client.query('ROLLBACK');
    } catch {
      this.#end(client, true);
      return;
    }
    this.#end(client, false);
  }

  /**
   * A secret the application keeps for itself (the key that signs a token): made the first time it is asked for, by
   * whichever server asks first, and read back from the database ever after, so that it outlives a restart and is
   * the same on every server.
   */
  async secret(name: string): Promise<string> {
    await this.query('INSERT INTO architecture.secrets (name, value) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING', [
      name,
      randomBytes(32).toString('hex'),
    ]);
    const { rows } = await this.query<{ value: string }>('SELECT value FROM architecture.secrets WHERE name = $1', [
      name,
    ]);
    return rows[0].value;
  }

  /** Releases the pool's connections: the application is stopping. */
  async close(): Promise<void> {
    if (PostgresDatabase.#shared === this) PostgresDatabase.#shared = undefined;
    this.#closed = true;
    const pool = this.#pool;
    this.#pool = undefined;
    await pool?.end();
  }

  #end(client: pg.PoolClient, destroy: boolean): void {
    const release = this.#release;
    this.#client = undefined;
    this.#release = undefined;
    client.release(destroy);
    release?.();
  }
}

export interface QueryResult<R> {
  rows: R[];
  rowCount: number;
}

/** The advisory lock every write transaction and every schema change takes, across every server on the database. */
const TRANSACTION_LOCK = 740500001;

function requireDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url)
    throw new Error('DATABASE_URL is not set: the application keeps its state in the PostgreSQL database it names');
  return url;
}
