import { randomUUID } from 'crypto';
import { Client, types } from 'pg';

import { PostgresLeadership } from './PostgresLeadership';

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

const ARCHITECTURE_SCHEMA = 'architecture';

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

/**
 * The PostgreSQL database the application keeps what it knows in (docs/adr/0044-the-state-is-kept-in-postgresql.md).
 *
 * One connection per process, as before. The connection serialises the write turns of this process
 * in memory (`acquire()`), and each write transaction also takes the database's advisory lock
 * (`WRITE_LOCK`), so transactions of several processes sharing the database run one at a time too.
 * Reads outside a transaction run on the same connection; they may see the writes of a transaction
 * still open, which is the honest limit of one connection. The outbox is built so that this never
 * publishes a fact (PostgresOutbox).
 * A second connection, opened at its first use, takes the statements written outside the write turn and any transaction
 * (`autonomous()`, ADR 159): the counters a refusal must not undo.
 *
 * Each context declares its tables in its own schema (`declare(schema, ddl)`); the building blocks'
 * own tables (the outbox, the inbox, the settings) are in the `architecture` schema. Adapters write
 * unqualified table names, and `migrate()` puts every declared schema on the connection's search path.
 * Table names are therefore unique across the contexts.
 */
export class PostgresDatabase {
  readonly #client: Client;
  readonly #url: string;
  /** Who this process is to the other processes on the database: the outbox entries it claims carry it (ADR 184). */
  readonly instance: string = randomUUID();

  /** The second connection `autonomous()` writes on, opened at its first statement (ADR 159). */
  #autonomous: Promise<Client> | null = null;
  /** The statements of the second connection, one after the other, as the driver asks. */
  #autonomousQueue: Promise<unknown> = Promise.resolve();
  #turn: Promise<void> = Promise.resolve();
  #declared: { schema: string; ddl: string }[] = [];
  #inTransaction = false;
  #closed = false;

  private constructor(client: Client, url: string) {
    this.#client = client;
    this.#url = url;
    this.declare(ARCHITECTURE_SCHEMA, ARCHITECTURE_DDL);
  }

  /** Connects to the database at `url`. Its tables are made by `migrate()`, once every adapter has declared its own. */
  static async open(url: string): Promise<PostgresDatabase> {
    const client = new Client({ connectionString: url });
    // A connection lost while idle is emitted on the client: without a listener the process would crash on it. The
    // statements in flight and the next ones fail with the same error, and their callers report it.
    client.on('error', () => undefined);
    await client.connect();
    return new PostgresDatabase(client, url);
  }

  /**
   * Keeps `ddl` to run in `schema` when the database is migrated. An adapter declares its tables in its
   * constructor, so the same DDL may be declared twice (two adapters over one table): it runs once.
   */
  declare(schema: string, ddl: string): void {
    if (this.#declared.some(each => each.schema === schema && each.ddl === ddl)) return;
    this.#declared.push({ schema, ddl });
  }

  /**
   * Creates the declared schemas and tables, in one transaction under the advisory lock, so two
   * processes starting on an empty database make them once. Then the connection's search path holds
   * every declared schema.
   */
  async migrate(): Promise<void> {
    const release = await this.acquire();
    try {
      const schemas = [...new Set(this.#declared.map(each => each.schema))];
      try {
        await this.#client.query(BEGIN_WITH_WRITE_LOCK);
        for (const schema of schemas) {
          await this.#client.query(`CREATE SCHEMA IF NOT EXISTS ${identifier(schema)}`);
        }
        for (const { schema, ddl } of this.#declared) {
          const path = [schema, ...schemas.filter(each => each !== schema)].map(identifier).join(', ');
          await this.#client.query(`SET LOCAL search_path TO ${path}`);
          await this.#client.query(ddl);
        }
        await this.#client.query('COMMIT');
      } catch (error) {
        await this.#client.query('ROLLBACK');
        throw error;
      }
      await this.#client.query(`SET search_path TO ${schemas.map(identifier).join(', ')}`);
    } finally {
      release();
    }
  }

  /**
   * Uses the declared schemas as `migrate()` leaves them, without creating anything (ADR 158): the connection's search path
   * holds every declared schema. For a process that finds the tables another one made (the STDIO entry).
   */
  async attach(): Promise<void> {
    const release = await this.acquire();
    try {
      const schemas = [...new Set(this.#declared.map(each => each.schema))];
      if (schemas.length) await this.#client.query(`SET search_path TO ${schemas.map(identifier).join(', ')}`);
    } finally {
      release();
    }
  }

  /** The write turn: resolves, with the function that ends it, once every earlier turn has ended. */
  acquire(): Promise<() => void> {
    let release!: () => void;
    const held = new Promise<void>(resolve => (release = resolve));
    const turn = this.#turn.then(() => release);
    this.#turn = this.#turn.then(() => held);
    return turn;
  }

  /** Runs `work` in its own write turn, outside any transaction: one autocommit statement or a few. */
  async exclusive<T>(work: () => Promise<T>): Promise<T> {
    const release = await this.acquire();
    try {
      return await work();
    } finally {
      release();
    }
  }

  /** Opens the transaction of the write turn held by the caller, and takes the database's write lock for it. */
  async begin(): Promise<void> {
    this.#inTransaction = true;
    try {
      await this.#client.query(BEGIN_WITH_WRITE_LOCK);
    } catch (error) {
      await this.rollback();
      throw error;
    }
  }

  async commit(): Promise<void> {
    await this.#client.query('COMMIT');
    this.#inTransaction = false;
  }

  async rollback(): Promise<void> {
    if (!this.#inTransaction) return;
    await this.#client.query('ROLLBACK');
    this.#inTransaction = false;
  }

  /** Whether the connection is inside a transaction: the outbox stages what it stores while it is. */
  get inTransaction(): boolean {
    return this.#inTransaction;
  }

  /** The first row of `sql`, or undefined. `?` are the parameters, in order. */
  async get<R>(sql: string, ...params: unknown[]): Promise<R | undefined> {
    const { rows } = await this.#client.query(toPositional(sql), params);
    return rows[0] as R | undefined;
  }

  /** Every row of `sql`. */
  async all<R>(sql: string, ...params: unknown[]): Promise<R[]> {
    const { rows } = await this.#client.query(toPositional(sql), params);
    return rows as R[];
  }

  /** Runs `sql` and resolves to the number of rows it changed. */
  async run(sql: string, ...params: unknown[]): Promise<number> {
    const { rowCount } = await this.#client.query(toPositional(sql), params);
    return rowCount ?? 0;
  }

  /** Several statements, with no parameters. */
  async exec(sql: string): Promise<void> {
    await this.#client.query(sql);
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
   * Runs `sql` on a connection of its own, outside the write turn and outside any transaction, and commits it at once (ADR 159):
   * for a count that must outlive the transaction of the request that makes it — an attempt at a secret refused, whose command
   * rolls back — and for a count made on every request, which must neither join another request's transaction on the shared
   * connection nor wait for its write turn. One statement, atomic on its own (an `INSERT … ON CONFLICT … DO UPDATE … RETURNING`):
   * the second connection takes no write lock, so its statements touch only tables nothing writes in a transaction. Its search path
   * holds the declared schemas, as the main connection's does once migrated. Resolves to the rows the statement returns.
   */
  async autonomous<R>(sql: string, ...params: unknown[]): Promise<R[]> {
    if (this.#closed) throw new Error('The database is closed');
    const run = this.#autonomousQueue.then(async () => {
      const client = await (this.#autonomous ??= this.#openAutonomous());
      const { rows } = await client.query(toPositional(sql), params);
      return rows as R[];
    });
    this.#autonomousQueue = run.catch(() => undefined);
    return run;
  }

  async #openAutonomous(): Promise<Client> {
    const client = new Client({ connectionString: this.#url });
    // A connection lost is opened again at the next statement; the statements in flight fail and their callers report it.
    client.on('error', () => {
      this.#autonomous = null;
    });
    try {
      await client.connect();
      const schemas = [...new Set(this.#declared.map(each => each.schema))];
      if (schemas.length) await client.query(`SET search_path TO ${schemas.map(identifier).join(', ')}`);
      return client;
    } catch (error) {
      this.#autonomous = null;
      await client.end().catch(() => undefined);
      throw error;
    }
  }

  /**
   * Which one of the processes sharing this database leads (docs/adr/0182), on a connection of its own: the sweeps and the sending of
   * the owed notices run where it answers true.
   */
  leadership(): PostgresLeadership {
    return new PostgresLeadership(this.#url);
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    const autonomous = this.#autonomous;
    this.#autonomous = null;
    if (autonomous) await autonomous.then(client => client.end()).catch(() => undefined);
    await this.#client.end();
  }
}
