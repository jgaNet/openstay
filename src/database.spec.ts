import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from './database';

describe('the database', () => {
  let directory: string;
  let path: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'openstay-database-'));
    path = join(directory, 'openstay.db');
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('gives a listings table made before publication times existed the column, and keeps its rows', () => {
    const old = new DatabaseSync(path);
    old.exec(`
      CREATE TABLE listings (
        id TEXT PRIMARY KEY, host_id TEXT NOT NULL, title TEXT NOT NULL, city TEXT NOT NULL,
        capacity INTEGER NOT NULL, nightly_price INTEGER NOT NULL, cleaning_fee INTEGER NOT NULL,
        cancellation_policy TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL
      );
      INSERT INTO listings VALUES ('old', 'host', 'Old place', 'Lisbon', 2, 12000, 0, 'flexible', 'published', '2026-01-01T00:00:00.000Z');
    `);
    old.close();

    const db = openDatabase(path);
    const columns = (db.prepare('PRAGMA table_info(listings)').all() as unknown as { name: string }[]).map(
      column => column.name,
    );
    expect(columns).toContain('published_at');
    expect(db.prepare("SELECT title, published_at FROM listings WHERE id = 'old'").get()).toEqual({
      title: 'Old place',
      published_at: null,
    });
    db.close();

    openDatabase(path).close();
  });
});
