import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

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
    seq SERIAL PRIMARY KEY,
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
export class PostgresFavourites implements IFavouritesRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('listings', FAVOURITES_SCHEMA);
  }

  async findByTraveller(travellerId: string): Promise<Favourites | null> {
    const row = await this.database.get<Row>('SELECT * FROM favourites WHERE traveller_id = ?', travellerId);
    if (!row) return null;

    const listings = await this.database.all<{ listing_id: string; saved_at: string }>(
      'SELECT listing_id, saved_at FROM favourite_listings WHERE traveller_id = ? ORDER BY seq',
      travellerId,
    );
    return Favourites.fromSnapshot({
      id: row.id,
      travellerId: row.traveller_id,
      listings: listings.map(each => ({ listingId: each.listing_id, savedAt: each.saved_at })),
      version: row.version,
    });
  }

  async save(favourites: Favourites): Promise<IResult<undefined>> {
    const s = favourites.toSnapshot();
    const conflict = () =>
      Result.fail(
        new ConcurrencyConflictException('Listings', 'The favourites changed since they were read', {
          travellerId: s.travellerId,
        }),
      );

    if (favourites.version === 0) {
      // Two first saves of one traveller race on its one row; the second inserts nothing and is a conflict, re-decided
      // on the first's list. `ON CONFLICT DO NOTHING` says so without an error that would abort the transaction.
      const inserted = await this.database.run(
        'INSERT INTO favourites (id, traveller_id, version) VALUES (?, ?, 1) ON CONFLICT DO NOTHING',
        s.id,
        s.travellerId,
      );
      if (inserted === 0) return conflict();
    } else {
      const changes = await this.database.run(
        'UPDATE favourites SET version = ? WHERE traveller_id = ? AND version = ?',
        favourites.version + 1,
        s.travellerId,
        favourites.version,
      );
      if (changes === 0) return conflict();
    }

    // The version check made this write the only one of the list. A save adds the listing it saved, at the end, and
    // removes the one it removed: the rows already there keep their order, which is when they were saved.
    const stored = new Set(
      (
        await this.database.all<{ listing_id: string }>(
          'SELECT listing_id FROM favourite_listings WHERE traveller_id = ?',
          s.travellerId,
        )
      ).map(row => row.listing_id),
    );
    const wanted = new Set(s.listings.map(each => each.listingId));
    for (const listingId of stored) {
      if (!wanted.has(listingId)) {
        await this.database.run(
          'DELETE FROM favourite_listings WHERE traveller_id = ? AND listing_id = ?',
          s.travellerId,
          listingId,
        );
      }
    }
    for (const each of s.listings) {
      if (!stored.has(each.listingId)) {
        await this.database.run(
          'INSERT INTO favourite_listings (traveller_id, listing_id, saved_at) VALUES (?, ?, ?)',
          s.travellerId,
          each.listingId,
          each.savedAt,
        );
      }
    }
    return Result.ok();
  }
}
