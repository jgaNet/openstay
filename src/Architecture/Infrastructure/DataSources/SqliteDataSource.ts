import { DatabaseSync } from 'node:sqlite';

/**
 * One SQLite database file, opened once per path and shared by every adapter that keeps its
 * state there (ADR 2). The file is written with a write-ahead log and a full sync, so that a
 * transaction a commit reported is on disk when the process dies right after.
 *
 * A statement that writes runs only inside `transaction()`, which a unit of work calls at commit:
 * the calls are synchronous, so two requests never interleave inside one transaction.
 */
export class SqliteDataSource {
  static readonly #opened = new Map<string, SqliteDataSource>();

  readonly database: DatabaseSync;

  private constructor(readonly path: string) {
    this.database = new DatabaseSync(path);
    this.database.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000;');
  }

  /** The data source of that file, opened on first use; `:memory:` is one database per process. */
  static open(path: string): SqliteDataSource {
    let source = SqliteDataSource.#opened.get(path);
    if (!source) {
      source = new SqliteDataSource(path);
      SqliteDataSource.#opened.set(path, source);
    }
    return source;
  }

  /** Runs the steps in one transaction: all of them are stored, or none is. */
  transaction(steps: Array<(database: DatabaseSync) => void>): void {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      steps.forEach(step => step(this.database));
      this.database.exec('COMMIT');
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  close(): void {
    this.database.close();
    SqliteDataSource.#opened.delete(this.path);
  }
}
