import { DatabaseSync } from 'node:sqlite';

/**
 * The SQLite file the application keeps what it knows in (docs/adr/0002-state-in-sqlite-and-tokens.md).
 *
 * One connection, shared by the process. SQLite runs one write transaction at a time anyway, so
 * the connection serialises them itself: `acquire()` gives the one write turn, in the order the
 * callers asked for it, and a unit of work holds it from its `BEGIN` to its `COMMIT`. Without
 * that turn, two requests awaiting in the middle of their transactions would share one
 * connection and one `BEGIN`, and a rollback would undo the other's writes.
 *
 * Reads outside a transaction run on the same connection; they may see the writes of a
 * transaction still open, which is the honest limit of one connection. The outbox is the one
 * place where that matters, and it is built so that nothing staged is ever published (SqliteOutbox).
 *
 * The building blocks' own tables are created here; a context creates its tables in its wiring.
 */
export class SqliteDatabase {
  readonly connection: DatabaseSync;
  #turn: Promise<void> = Promise.resolve();

  constructor(path: string) {
    this.connection = new DatabaseSync(path);
    this.connection.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS outbox (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL CHECK (status IN ('staged', 'pending')),
        name TEXT NOT NULL,
        payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS settings (
        name TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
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
  async exclusive<T>(work: () => T): Promise<T> {
    const release = await this.acquire();
    try {
      return work();
    } finally {
      release();
    }
  }

  /**
   * A value the database keeps for the application, made once with `make()` and the same ever
   * after, across restarts: how a signing key outlives the process that made it.
   */
  setting(name: string, make: () => string): string {
    const row = this.connection.prepare('SELECT value FROM settings WHERE name = ?').get(name) as
      { value: string } | undefined;
    if (row) return row.value;

    const value = make();
    this.connection.prepare('INSERT INTO settings (name, value) VALUES (?, ?)').run(name, value);
    return value;
  }

  close(): void {
    this.connection.close();
  }
}
