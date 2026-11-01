import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { IFavourites } from '@Contexts/Listings/Application/Ports/IFavourites';
import { IFavouriteQueries } from '@Contexts/Listings/Application/Ports/IFavouriteQueries';
import { FavouriteReadModel } from '@Contexts/Listings/Application/ReadModel/FavouriteReadModel';
import { Favourites } from '@Contexts/Listings/Domain/Favourites/Favourites';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

type FavouritesRow = { id: string; traveller_id: string; version: number };
type SavedRow = { listing_id: string; saved_at: string };
type FavouriteRow = { id: string; title: string; city: string; nightly_price: number; status: string };

/**
 * The favourites in the application's database: one row per traveller's list, and one row per saved listing with the
 * moment it was saved. The write side saves a whole list at the version it was read at (ADR 8). The read side joins each
 * saved listing to the listings table, so the list shows what each listing says now, its state included (ADR 17).
 */
export class SqliteFavourites implements IFavourites, IFavouriteQueries {
  constructor(private database: SqliteDatabase) {
    database.connection.exec(`
      CREATE TABLE IF NOT EXISTS traveller_favourites (
        id TEXT PRIMARY KEY,
        traveller_id TEXT NOT NULL UNIQUE,
        version INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS favourites (
        traveller_id TEXT NOT NULL,
        listing_id TEXT NOT NULL,
        saved_at TEXT NOT NULL,
        PRIMARY KEY (traveller_id, listing_id)
      );
    `);
  }

  async load(travellerId: string): Promise<Favourites | null> {
    const connection = this.database.connection;
    const row = connection
      .prepare('SELECT id, traveller_id, version FROM traveller_favourites WHERE traveller_id = ?')
      .get(travellerId) as FavouritesRow | undefined;
    if (!row) return null;

    const saved = connection
      .prepare('SELECT listing_id, saved_at FROM favourites WHERE traveller_id = ? ORDER BY rowid')
      .all(travellerId) as SavedRow[];
    return Favourites.fromSnapshot({
      id: row.id,
      travellerId: row.traveller_id,
      saved: saved.map(entry => ({ listingId: entry.listing_id, savedAt: entry.saved_at })),
      version: row.version,
    });
  }

  async save(favourites: Favourites): Promise<IResult<unknown>> {
    const snapshot = favourites.toSnapshot();
    const connection = this.database.connection;

    if (snapshot.version === 0) {
      try {
        connection
          .prepare('INSERT INTO traveller_favourites (id, traveller_id, version) VALUES (?, ?, ?)')
          .run(snapshot.id, snapshot.travellerId, snapshot.version + 1);
      } catch {
        // The list was made by another writer since it was read: a lost race, not a crash.
        return Result.fail(new ConcurrencyConflictException('Listings', 'The favourites changed since they were read'));
      }
    } else {
      const updated = connection
        .prepare('UPDATE traveller_favourites SET version = ? WHERE id = ? AND version = ?')
        .run(snapshot.version + 1, snapshot.id, snapshot.version);
      if (updated.changes === 0) {
        return Result.fail(new ConcurrencyConflictException('Listings', 'The favourites changed since they were read'));
      }
    }

    connection.prepare('DELETE FROM favourites WHERE traveller_id = ?').run(snapshot.travellerId);
    const insert = connection.prepare('INSERT INTO favourites (traveller_id, listing_id, saved_at) VALUES (?, ?, ?)');
    for (const saved of snapshot.saved) insert.run(snapshot.travellerId, saved.listingId, saved.savedAt);
    return Result.ok();
  }

  async findByTraveller(travellerId: string): Promise<FavouriteReadModel[]> {
    const rows = this.database.connection
      .prepare(
        `SELECT l.id, l.title, l.city, l.nightly_price, l.status
         FROM favourites f JOIN listings l ON l.id = f.listing_id
         WHERE f.traveller_id = ?
         ORDER BY f.saved_at DESC, f.rowid DESC`,
      )
      .all(travellerId) as FavouriteRow[];
    return rows.map(row => ({
      id: row.id,
      title: row.title,
      city: row.city,
      nightlyPrice: row.nightly_price,
      status: row.status as ListingStatus,
    }));
  }
}
