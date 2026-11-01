import type { DatabaseSync } from 'node:sqlite';

/**
 * What an account may do on a listing. The host may do everything on it; a `manager` of the listing's organisation may do
 * what its host may; a `viewer` only reads it. Anyone else has no access (`undefined`).
 */
export type ListingAccess = 'host' | 'manager' | 'viewer';

/**
 * The access `accountId` has to a listing, read as the database keeps it now, so a member removed or downgraded loses it
 * at once. `undefined` when the account is neither the listing's host nor a member of its organisation, or when there is
 * no such listing.
 */
export function accessToListing(
  database: DatabaseSync,
  listingId: string,
  accountId: string,
): ListingAccess | undefined {
  const row = database
    .prepare(
      `SELECT l.host_id AS host_id, m.role AS role
         FROM listings AS l
         LEFT JOIN organisation_members AS m ON m.organisation_id = l.organisation_id AND m.account_id = ?
        WHERE l.id = ?`,
    )
    .get(accountId, listingId) as { host_id: string; role: 'manager' | 'viewer' | null } | undefined;
  if (row === undefined) {
    return undefined;
  }
  if (row.host_id === accountId) {
    return 'host';
  }
  return row.role ?? undefined;
}
