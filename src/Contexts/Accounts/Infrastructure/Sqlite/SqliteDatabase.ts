import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { SqliteOutbox } from '@Contexts/Accounts/Infrastructure/Sqlite/SqliteOutbox';

/**
 * The accounts' database: one SQLite file (DATABASE_PATH names it), holding the accounts, the outbox
 * of their events, and a few settings such as the key tokens are signed with.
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

  constructor(private readonly path: () => string) {
    this.outbox = new SqliteOutbox(this);
  }

  /** Opens the file, creates its tables, and makes the token key if there is none yet. Idempotent. */
  open(): void {
    if (this.#writer) return;

    const file = this.path();
    mkdirSync(dirname(file), { recursive: true });

    const writer = new DatabaseSync(file);
    writer.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        roles TEXT NOT NULL,
        version INTEGER NOT NULL
      );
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

    if (!writer.prepare('SELECT value FROM settings WHERE key = ?').get('token-secret')) {
      writer
        .prepare('INSERT INTO settings (key, value) VALUES (?, ?)')
        .run('token-secret', randomBytes(32).toString('hex'));
    }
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

  /** The key tokens are signed with: stored once, so a restart keeps every token valid. */
  tokenSecret(): string {
    const row = this.writer.prepare('SELECT value FROM settings WHERE key = ?').get('token-secret') as
      { value: string } | undefined;
    if (!row) throw new Error('The token secret is missing: the database was not opened');
    return row.value;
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
