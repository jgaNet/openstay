import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';

import { Favourites } from '@Contexts/Listings/Domain/Favourites/Favourites';
import { IFavouritesRepository } from '@Contexts/Listings/Domain/Favourites/Ports/IFavouritesRepository';

import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

type FavouritesRow = { id: string; traveller_id: string; version: number };
type EntryRow = { listing_id: string; saved_at: string };

/** Favourites in the application's database. The version check is the write itself (UPDATE ... WHERE version = ?). */
export class SqliteFavouritesRepository implements IFavouritesRepository {
  constructor(private readonly db: SqliteDatabase) {}

  async findByTraveller(travellerId: string): Promise<Favourites | undefined> {
    const row = this.db.writer
      .prepare('SELECT id, traveller_id, version FROM favourites WHERE traveller_id = ?')
      .get(travellerId) as FavouritesRow | undefined;
    if (!row) return undefined;

    const entries = this.db.writer
      .prepare('SELECT listing_id, saved_at FROM favourite_entries WHERE favourites_id = ? ORDER BY rowid ASC')
      .all(row.id) as EntryRow[];
    return Favourites.fromSnapshot({
      id: row.id,
      travellerId: row.traveller_id,
      version: Number(row.version),
      saved: entries.map(entry => ({ listingId: entry.listing_id, savedAt: entry.saved_at })),
    });
  }

  async save(favourites: Favourites): Promise<IResult<unknown>> {
    const snapshot = favourites.toSnapshot();
    const { id, version, travellerId } = snapshot;
    try {
      if (version === 0) {
        this.db.writer
          .prepare('INSERT INTO favourites (id, traveller_id, version) VALUES (?, ?, ?)')
          .run(id, travellerId, 1);
      } else {
        const { changes } = this.db.writer
          .prepare('UPDATE favourites SET version = ? WHERE id = ? AND version = ?')
          .run(version + 1, id, version);
        if (Number(changes) === 0) {
          return Result.fail(
            new ConcurrencyConflictException('Listings', 'The favourites changed since they were read', {
              travellerId,
            }),
          );
        }
      }

      this.db.writer.prepare('DELETE FROM favourite_entries WHERE favourites_id = ?').run(id);
      const insert = this.db.writer.prepare(
        'INSERT INTO favourite_entries (favourites_id, listing_id, saved_at) VALUES (?, ?, ?)',
      );
      for (const entry of snapshot.saved) insert.run(id, entry.listingId, entry.savedAt);
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}
