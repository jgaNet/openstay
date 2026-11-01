/**
 * A traveller's favourites: one row per traveller, and one row per saved listing, with when it was saved. The listing's
 * own row is read by the query, so a listing's state is always what the listing says now.
 */
export const favouritesSchema = `
  CREATE TABLE IF NOT EXISTS favourites (
    id TEXT PRIMARY KEY,
    traveller_id TEXT NOT NULL UNIQUE,
    version INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS favourite_entries (
    favourites_id TEXT NOT NULL,
    listing_id TEXT NOT NULL,
    saved_at TEXT NOT NULL,
    PRIMARY KEY (favourites_id, listing_id)
  );
`;
