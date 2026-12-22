import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import {
  IListingPhotoRewrites,
  PhotoOwedRewrite,
  PhotoRewriteOutcome,
} from '@Contexts/Listings/Application/Ports/IListingPhotoRewrites';

/**
 * The photos owed their rewrite (ADR 160), in the `listings` schema: one row per object kept before ADR 157, its outcome NULL until
 * the backfill records one. The table is made once, and filled in the same statement with every photo the listings held then: a
 * database made after it, or a photo kept since, owes nothing — those were normalised when they came in. It is a migration
 * (ADR 209): it runs once, and does nothing where the table is there already.
 */
export const LISTING_PHOTO_REWRITES_SCHEMA = `
  DO $$
  BEGIN
    IF to_regclass('listing_photo_rewrites') IS NULL THEN
      CREATE TABLE listing_photo_rewrites (
        key TEXT NOT NULL PRIMARY KEY,
        outcome TEXT,
        done_at TEXT
      );
      IF to_regclass('listing_photos') IS NOT NULL THEN
        INSERT INTO listing_photo_rewrites (key) SELECT DISTINCT key FROM listing_photos;
      END IF;
    END IF;
  END
  $$;
`;

/**
 * The condition a read model puts on a photo `p` it shows to anyone (ADR 160): not one the normaliser refused to write again, whose
 * bytes may still hold what the phone wrote in them.
 */
export const NOT_REFUSED = `NOT EXISTS (SELECT 1 FROM listing_photo_rewrites r WHERE r.key = p.key AND r.outcome = 'refused')`;

export class PostgresListingPhotoRewrites implements IListingPhotoRewrites {
  constructor(private readonly database: PostgresDatabase) {
    database.migration('2026-12-16-listing-photo-rewrites', 'listings', LISTING_PHOTO_REWRITES_SCHEMA);
  }

  async owed(limit: number): Promise<PhotoOwedRewrite[]> {
    return this.database.all<PhotoOwedRewrite>(
      `SELECT r.key, (SELECT p.type FROM listing_photos p WHERE p.key = r.key LIMIT 1) AS type
         FROM listing_photo_rewrites r
        WHERE r.outcome IS NULL
        ORDER BY r.key
        LIMIT ?`,
      limit,
    );
  }

  async record(key: string, outcome: PhotoRewriteOutcome, at: Date, size?: number): Promise<void> {
    await this.database.run(
      'UPDATE listing_photo_rewrites SET outcome = ?, done_at = ? WHERE key = ? AND outcome IS NULL',
      outcome,
      at.toISOString(),
      key,
    );
    // The size a photo is answered at is the bytes kept (ADR 157): the listing's row of the photo follows the bytes written again.
    if (size !== undefined) await this.database.run('UPDATE listing_photos SET size = ? WHERE key = ?', size, key);
  }
}
