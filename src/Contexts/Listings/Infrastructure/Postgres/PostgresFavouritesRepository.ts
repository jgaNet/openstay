import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';

import { Favourites } from '@Contexts/Listings/Domain/Favourites/Favourites';
import { IFavouritesRepository } from '@Contexts/Listings/Domain/Favourites/Ports/IFavouritesRepository';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

type FavouritesRow = { id: string; traveller_id: string; version: number };
type EntryRow = { listing_id: string; saved_at: string };

/** Favourites in the application's database. The version check is the write itself (UPDATE ... WHERE version = ?). */
export class PostgresFavouritesRepository implements IFavouritesRepository {
  constructor(private readonly db: PostgresDatabase) {}

  async findByTraveller(travellerId: string): Promise<Favourites | undefined> {
    const row = (await this.db.writer.get(
      'SELECT id, traveller_id, version FROM favourites WHERE traveller_id = ?',
      travellerId,
    )) as FavouritesRow | undefined;
    if (!row) return undefined;

    const entries = (await this.db.writer.all(
      'SELECT listing_id, saved_at FROM favourite_entries WHERE favourites_id = ? ORDER BY seq ASC',
      row.id,
    )) as EntryRow[];
    return Favourites.fromSnapshot({
      id: row.id,
      travellerId: row.traveller_id,
      version: Number(row.version),
      saved: entries.map(entry => ({ listingId: entry.listing_id, savedAt: entry.saved_at })),
    });
  }

  async forget(travellerId: string): Promise<IResult<unknown>> {
    try {
      const row = (await this.db.writer.get('SELECT id FROM favourites WHERE traveller_id = ?', travellerId)) as
        { id: string } | undefined;
      if (!row) return Result.ok();

      await this.db.writer.run('DELETE FROM favourite_entries WHERE favourites_id = ?', row.id);
      await this.db.writer.run('DELETE FROM favourites WHERE id = ?', row.id);
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }

  async save(favourites: Favourites): Promise<IResult<unknown>> {
    const snapshot = favourites.toSnapshot();
    const { id, version, travellerId } = snapshot;
    try {
      if (version === 0) {
        await this.db.writer.run(
          'INSERT INTO favourites (id, traveller_id, version) VALUES (?, ?, ?)',
          id,
          travellerId,
          1,
        );
      } else {
        const { changes } = await this.db.writer.run(
          'UPDATE favourites SET version = ? WHERE id = ? AND version = ?',
          version + 1,
          id,
          version,
        );
        if (Number(changes) === 0) {
          return Result.fail(
            new ConcurrencyConflictException('Listings', 'The favourites changed since they were read', {
              travellerId,
            }),
          );
        }
      }

      await this.db.writer.run('DELETE FROM favourite_entries WHERE favourites_id = ?', id);
      for (const entry of snapshot.saved) {
        await this.db.writer.run(
          'INSERT INTO favourite_entries (favourites_id, listing_id, saved_at) VALUES (?, ?, ?)',
          id,
          entry.listingId,
          entry.savedAt,
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}
