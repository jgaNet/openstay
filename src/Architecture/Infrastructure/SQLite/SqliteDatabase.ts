import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

/**
 * The application's SQLite database, opened once: what the application keeps lives in the file
 * DATABASE_PATH names (`:memory:` for a test). One connection serves the application, and one
 * transaction is open on it at a time: `begin()` queues a transaction that starts while another
 * is open, so that a `BEGIN` never meets a transaction of another request on the same connection.
 *
 * The outbox table lives here too, so that a domain event is made durable in the transaction of
 * the state it describes (see SqliteOutbox).
 */
export class SqliteDatabase {
  static #shared: SqliteDatabase | undefined;

  /** The database the application runs on: DATABASE_PATH, opened the first time it is asked for. */
  static get shared(): SqliteDatabase {
    SqliteDatabase.#shared ??= new SqliteDatabase(process.env.DATABASE_PATH || 'openstay.sqlite');
    return SqliteDatabase.#shared;
  }

  readonly connection: DatabaseSync;
  #queue: Promise<void> = Promise.resolve();
  #release: (() => void) | undefined;

  constructor(path: string) {
    this.connection = new DatabaseSync(path);
    this.connection.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
    this.connection.exec(`
      CREATE TABLE IF NOT EXISTS outbox (id TEXT PRIMARY KEY, name TEXT NOT NULL, payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS secrets (name TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
  }

  /** Whether a transaction is open on the connection: what it wrote is not yet committed. */
  get inTransaction(): boolean {
    return this.#release !== undefined;
  }

  /** Opens a transaction once every transaction that began before it has ended. */
  async begin(): Promise<void> {
    const previous = this.#queue;
    let release!: () => void;
    this.#queue = new Promise<void>(resolve => (release = resolve));
    await previous;
    try {
      this.connection.exec('BEGIN IMMEDIATE');
    } catch (error) {
      release();
      throw error;
    }
    this.#release = release;
  }

  /** Commits the open transaction; a commit that fails rolls it back, and the next one may begin. */
  commit(): void {
    const release = this.#release;
    this.#release = undefined;
    try {
      this.connection.exec('COMMIT');
    } catch (error) {
      this.#rollbackQuietly();
      throw error;
    } finally {
      release?.();
    }
  }

  rollback(): void {
    const release = this.#release;
    this.#release = undefined;
    try {
      this.connection.exec('ROLLBACK');
    } finally {
      release?.();
    }
  }

  /**
   * A secret the application keeps for itself (the key that signs a token): made the first time it is
   * asked for, and read back from the database ever after, so that it outlives a restart.
   */
  secret(name: string): string {
    const row = this.connection.prepare('SELECT value FROM secrets WHERE name = ?').get(name) as
      { value: string } | undefined;
    if (row) return row.value;

    const value = randomBytes(32).toString('hex');
    this.connection.prepare('INSERT INTO secrets (name, value) VALUES (?, ?)').run(name, value);
    return value;
  }

  #rollbackQuietly(): void {
    try {
      this.connection.exec('ROLLBACK');
    } catch {
      // Nothing was open, or the connection is gone: the commit's own error is the one to report.
    }
  }
}
