import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { Favourites } from '@Contexts/Listings/Domain/Favourites/Favourites';
import { IFavouritesRepository } from '@Contexts/Listings/Domain/Favourites/Ports/IFavouritesRepository';

/**
 * One row a traveller's list, and a row per listing saved to it. `seq` is the order the listings were saved in, which the
 * favourites read newest first; a listing removed and saved again is a new row, saved now.
 */
export const FAVOURITES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS favourites (
    id TEXT NOT NULL PRIMARY KEY,
    traveller_id TEXT NOT NULL UNIQUE,
    version INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS favourite_listings (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    traveller_id TEXT NOT NULL,
    listing_id TEXT NOT NULL,
    saved_at TEXT NOT NULL,
    UNIQUE (traveller_id, listing_id)
  );
`;

type Row = { id: string; traveller_id: string; version: number };

/**
 * The favourites lists in the database. The version is the optimistic-concurrency check (ADR 8): a list read at version n
 * is stored at n + 1 only if its row is still at n, and otherwise the save is a conflict the handler re-decides.
 */
export class SqliteFavourites implements IFavouritesRepository {
  constructor(private readonly database: SqliteDatabase) {
    database.connection.exec(FAVOURITES_SCHEMA);
  }

  async findByTraveller(travellerId: string): Promise<Favourites | null> {
    const { connection } = this.database;
    const row = connection.prepare('SELECT * FROM favourites WHERE traveller_id = ?').get(travellerId) as
      Row | undefined;
    if (!row) return null;

    const listings = connection
      .prepare('SELECT listing_id, saved_at FROM favourite_listings WHERE traveller_id = ? ORDER BY seq')
      .all(travellerId) as { listing_id: string; saved_at: string }[];
    return Favourites.fromSnapshot({
      id: row.id,
      travellerId: row.traveller_id,
      listings: listings.map(each => ({ listingId: each.listing_id, savedAt: each.saved_at })),
      version: row.version,
    });
  }

  async save(favourites: Favourites): Promise<IResult<undefined>> {
    const { connection } = this.database;
    const s = favourites.toSnapshot();
    const conflict = () =>
      Result.fail(
        new ConcurrencyConflictException('Listings', 'The favourites changed since they were read', {
          travellerId: s.travellerId,
        }),
      );

    if (favourites.version === 0) {
      try {
        connection
          .prepare('INSERT INTO favourites (id, traveller_id, version) VALUES (?, ?, 1)')
          .run(s.id, s.travellerId);
      } catch (error) {
        // Two first saves of one traveller race on its one row; the second is a conflict, re-decided on the first's list.
        if (error instanceof Error && /UNIQUE constraint failed/.test(error.message)) return conflict();
        throw error;
      }
    } else {
      const { changes } = connection
        .prepare('UPDATE favourites SET version = ? WHERE traveller_id = ? AND version = ?')
        .run(favourites.version + 1, s.travellerId, favourites.version);
      if (changes === 0) return conflict();
    }

    // The version check made this write the only one of the list. A save adds the listing it saved, at the end, and
    // removes the one it removed: the rows already there keep their order, which is when they were saved.
    const stored = new Set(
      (
        connection.prepare('SELECT listing_id FROM favourite_listings WHERE traveller_id = ?').all(s.travellerId) as {
          listing_id: string;
        }[]
      ).map(row => row.listing_id),
    );
    const wanted = new Set(s.listings.map(each => each.listingId));
    const remove = connection.prepare('DELETE FROM favourite_listings WHERE traveller_id = ? AND listing_id = ?');
    for (const listingId of stored) if (!wanted.has(listingId)) remove.run(s.travellerId, listingId);
    const add = connection.prepare(
      'INSERT INTO favourite_listings (traveller_id, listing_id, saved_at) VALUES (?, ?, ?)',
    );
    for (const each of s.listings)
      if (!stored.has(each.listingId)) add.run(s.travellerId, each.listingId, each.savedAt);
    return Result.ok();
  }
}
