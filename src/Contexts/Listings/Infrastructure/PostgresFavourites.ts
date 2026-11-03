import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

import { IFavourites } from '@Contexts/Listings/Application/Ports/IFavourites';
import { IFavouriteQueries } from '@Contexts/Listings/Application/Ports/IFavouriteQueries';
import { FavouriteReadModel } from '@Contexts/Listings/Application/ReadModel/FavouriteReadModel';
import { Favourites } from '@Contexts/Listings/Domain/Favourites/Favourites';
import { IFavouriteRecords } from '@Contexts/Listings/Domain/Ports/IFavouriteRecords';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

type FavouritesRow = { id: string; traveller_id: string; version: number };
type SavedRow = { listing_id: string; saved_at: string };
type FavouriteRow = { id: string; title: string; city: string; nightly_price: number; status: string };

/**
 * The favourites in the application's database: one row per traveller's list, and one row per saved listing with the
 * moment it was saved. The write side saves a whole list at the version it was read at (ADR 8). The read side joins each
 * saved listing to the listings table, so the list shows what each listing says now, its state included (ADR 17).
 */
export class PostgresFavourites implements IFavourites, IFavouriteQueries, IFavouriteRecords {
  constructor(private database: PostgresDatabase) {
    database.declare(
      'CREATE SCHEMA IF NOT EXISTS listings',
      `CREATE TABLE IF NOT EXISTS listings.traveller_favourites (
        id TEXT PRIMARY KEY,
        traveller_id TEXT NOT NULL UNIQUE,
        version INTEGER NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS listings.favourites (
        traveller_id TEXT NOT NULL,
        listing_id TEXT NOT NULL,
        saved_at TEXT NOT NULL,
        seq BIGINT GENERATED ALWAYS AS IDENTITY,
        PRIMARY KEY (traveller_id, listing_id)
      )`,
    );
  }

  async load(travellerId: string): Promise<Favourites | null> {
    const { rows } = await this.database.query<FavouritesRow>(
      'SELECT id, traveller_id, version FROM listings.traveller_favourites WHERE traveller_id = $1',
      [travellerId],
    );
    const row = rows[0];
    if (!row) return null;

    const { rows: saved } = await this.database.query<SavedRow>(
      'SELECT listing_id, saved_at FROM listings.favourites WHERE traveller_id = $1 ORDER BY seq',
      [travellerId],
    );
    return Favourites.fromSnapshot({
      id: row.id,
      travellerId: row.traveller_id,
      saved: saved.map(entry => ({ listingId: entry.listing_id, savedAt: entry.saved_at })),
      version: row.version,
    });
  }

  async forget(travellerId: string): Promise<void> {
    await this.database.query('DELETE FROM listings.favourites WHERE traveller_id = $1', [travellerId]);
    await this.database.query('DELETE FROM listings.traveller_favourites WHERE traveller_id = $1', [travellerId]);
  }

  async save(favourites: Favourites): Promise<IResult<unknown>> {
    const snapshot = favourites.toSnapshot();

    if (snapshot.version === 0) {
      // The list was made by another writer since it was read: a lost race, not a crash (and not an error that aborts the transaction).
      const inserted = await this.database.query(
        'INSERT INTO listings.traveller_favourites (id, traveller_id, version) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
        [snapshot.id, snapshot.travellerId, snapshot.version + 1],
      );
      if (inserted.rowCount === 0) {
        return Result.fail(new ConcurrencyConflictException('Listings', 'The favourites changed since they were read'));
      }
    } else {
      const updated = await this.database.query(
        'UPDATE listings.traveller_favourites SET version = $1 WHERE id = $2 AND version = $3',
        [snapshot.version + 1, snapshot.id, snapshot.version],
      );
      if (updated.rowCount === 0) {
        return Result.fail(new ConcurrencyConflictException('Listings', 'The favourites changed since they were read'));
      }
    }

    await this.database.query('DELETE FROM listings.favourites WHERE traveller_id = $1', [snapshot.travellerId]);
    for (const saved of snapshot.saved) {
      await this.database.query(
        'INSERT INTO listings.favourites (traveller_id, listing_id, saved_at) VALUES ($1, $2, $3)',
        [snapshot.travellerId, saved.listingId, saved.savedAt],
      );
    }
    return Result.ok();
  }

  async findByTraveller(travellerId: string): Promise<FavouriteReadModel[]> {
    const { rows } = await this.database.query<FavouriteRow>(
      `SELECT l.id, l.title, l.city, l.nightly_price, l.status
       FROM listings.favourites f JOIN listings.listings l ON l.id = f.listing_id
       WHERE f.traveller_id = $1
       ORDER BY f.saved_at COLLATE "C" DESC, f.seq DESC`,
      [travellerId],
    );
    return rows.map(row => ({
      id: row.id,
      title: row.title,
      city: row.city,
      nightlyPrice: row.nightly_price,
      status: row.status as ListingStatus,
    }));
  }
}
