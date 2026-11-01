import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from './database';

describe('the database', () => {
  let folder: string;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-database-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('dates the published listings of a file made before publication times were kept', () => {
    const path = join(folder, 'before.db');
    // The listings table as the schema stood before its publication time was added.
    const before = new DatabaseSync(path);
    before.exec(`CREATE TABLE listings (
        id                  TEXT PRIMARY KEY,
        host_id             TEXT NOT NULL,
        title               TEXT NOT NULL,
        city                TEXT NOT NULL,
        capacity            INTEGER NOT NULL,
        nightly_price       INTEGER NOT NULL,
        cleaning_fee        INTEGER NOT NULL,
        cancellation_policy TEXT NOT NULL,
        status              TEXT NOT NULL,
        created_at          TEXT NOT NULL
      );
      INSERT INTO listings VALUES
        ('live', 'host', 'Live', 'Lisbon', 2, 9000, 0, 'flexible', 'published', '2026-01-05T10:00:00.000Z'),
        ('draft', 'host', 'Draft', 'Lisbon', 2, 9000, 0, 'flexible', 'draft', '2026-01-06T10:00:00.000Z');
      PRAGMA user_version = 2;`);
    before.close();

    const database = openDatabase(path);
    const rows = database.prepare('SELECT id, published_at FROM listings ORDER BY id').all();
    database.close();

    expect(rows).toEqual([
      { id: 'draft', published_at: null },
      { id: 'live', published_at: '2026-01-05T10:00:00.000Z' },
    ]);
  });
});
