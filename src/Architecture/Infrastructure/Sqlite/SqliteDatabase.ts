import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { SqliteOutbox } from '@Architecture/Infrastructure/Sqlite/SqliteOutbox';

/**
 * The application's database (docs/adr/0002-one-database-for-the-application.md): one SQLite file
 * (DATABASE_PATH names it), holding the tables each context gives as its schema, the outbox of the
 * domain events, and a settings table of key values. The file knows no table of any context: a
 * context's tables are its schema, passed in when the database is made.
 *
 * One connection, the writer, carries every write, and a transaction holds a lock on it: a
 * request's transaction is never open on the connection while another request's runs, since an
 * open transaction is the connection's and not the request's. Reads that are not part of a
 * transaction go to a second connection, which in WAL mode sees only what has been committed.
 *
 * The file is opened once, before any request (`open()`), and every table is created then.
 */
export class SqliteDatabase {
  readonly outbox: SqliteOutbox;
  #writer?: DatabaseSync;
  #reader?: DatabaseSync;
  #tail: Promise<void> = Promise.resolve();
  #held = false;

  constructor(
    private readonly path: () => string,
    private readonly schemas: readonly string[],
  ) {
    this.outbox = new SqliteOutbox(this);
  }

  /** Opens the file, creates every context's tables, and the outbox's and the settings'. Idempotent. */
  open(): void {
    if (this.#writer) return;

    const file = this.path();
    mkdirSync(dirname(file), { recursive: true });

    const writer = new DatabaseSync(file);
    writer.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA busy_timeout = 5000;
      ${this.schemas.join('\n')}
      CREATE TABLE IF NOT EXISTS outbox (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
    this.#writer = writer;
  }

  /** The writer connection. Use it inside a transaction, or for a write the outbox makes. */
  get writer(): DatabaseSync {
    this.open();
    return this.#writer!;
  }

  /** The reader connection: what is committed, and nothing a transaction has yet to commit. */
  get reader(): DatabaseSync {
    this.open();
    this.#reader ??= new DatabaseSync(this.path());
    return this.#reader;
  }

  /** The value stored under this key; when there is none, `make()` is stored and returned, once. */
  setting(key: string, make: () => string): string {
    const row = this.writer.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
      { value: string } | undefined;
    if (row) return row.value;

    const value = make();
    this.writer.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(key, value);
    return value;
  }

  /** Waits for its turn on the writer, and resolves to the function that gives the turn back. */
  acquire(): Promise<() => void> {
    let release!: () => void;
    const turn = new Promise<void>(resolve => (release = resolve));
    const ready = this.#tail.then(() => {
      this.#held = true;
      return () => {
        this.#held = false;
        release();
      };
    });
    this.#tail = turn;
    return ready;
  }

  /** Whether a request's transaction is open on the writer right now. */
  isLocked(): boolean {
    return this.#held;
  }

  close(): void {
    this.#reader?.close();
    this.#writer?.close();
    this.#reader = undefined;
    this.#writer = undefined;
  }
}
