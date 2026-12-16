import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { HostPageOwner } from '@Contexts/Listings/Domain/HostPage/HostPage';
import { HostPageListingRead, HostPageRead } from '@Contexts/Listings/Domain/HostPage/HostPageReadModels';
import { IHostPageQueries } from '@Contexts/Listings/Domain/HostPage/Ports/IHostPageQueries';

import { HostPageRow } from './PostgresHostPages';
import { NOT_REFUSED } from './PostgresListingPhotoRewrites';

type ListingRow = {
  id: string;
  host_id: string;
  organisation_id: string | null;
  status: string;
  visibility: string | null;
  unlisted: number;
  title: string;
  city: string;
  nightly_price: number | null;
  currency: string;
  free_max_nights: number | null;
  cover_photo: string | null;
};

/**
 * The pages as read models: each page's row, and the listings it may show joined from the listings table as they are now — the
 * owner's own (an organisation's, or an account's in no organisation) and the ones picked, whoever's they are now — the most
 * recently created first, each with its cover photo, the first of the host's order. Which of them the page shows is the domain's.
 * Created by PostgresHostPages' schema and PostgresListings'.
 */
export class PostgresHostPageQueries implements IHostPageQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async findByName(name: string): Promise<HostPageRead | null> {
    const row = await this.database.get<HostPageRow>('SELECT * FROM host_pages WHERE name = ?', name);
    return row ? this.toRead(row) : null;
  }

  async findByOwners(owners: HostPageOwner[]): Promise<HostPageRead[]> {
    const pages: HostPageRead[] = [];
    for (const owner of owners) {
      const row = await this.database.get<HostPageRow>(
        'SELECT * FROM host_pages WHERE owner_kind = ? AND owner_id = ?',
        owner.kind,
        owner.id,
      );
      if (row) pages.push(await this.toRead(row));
    }
    return pages;
  }

  private async toRead(row: HostPageRow): Promise<HostPageRead> {
    const owner: HostPageOwner = { kind: row.owner_kind, id: row.owner_id };
    const picked = row.picked_json === null ? null : (JSON.parse(row.picked_json) as string[]);
    const ownClause =
      owner.kind === 'organisation' ? 'l.organisation_id = ?' : '(l.host_id = ? AND l.organisation_id IS NULL)';
    const listings = await this.database.all<ListingRow>(
      `SELECT l.id, l.host_id, l.organisation_id, l.status, l.visibility, l.unlisted, l.title, l.city, l.nightly_price,
              l.currency, l.free_max_nights,
              (SELECT p.url FROM listing_photos p WHERE p.listing_id = l.id AND ${NOT_REFUSED} ORDER BY p.seq LIMIT 1) AS cover_photo
         FROM listings l
        WHERE ${ownClause} OR l.id IN (SELECT value FROM json_array_elements_text(?::json))
        ORDER BY l.seq DESC`,
      owner.id,
      JSON.stringify(picked ?? []),
    );
    return { id: row.id, name: row.name, owner, picked, listings: listings.map(toListing) };
  }
}

function toListing(row: ListingRow): HostPageListingRead {
  const free = row.free_max_nights !== null;
  return {
    id: row.id,
    hostId: row.host_id,
    organisationId: row.organisation_id,
    status: row.status,
    listed: row.visibility !== 'unlisted',
    unit: row.unlisted === 1,
    title: row.title,
    city: row.city,
    coverPhoto: row.cover_photo,
    // A listing hosted for free asks no price: its nights read 0, as the search shows them (the free-hosting storm).
    nightlyPrice: free ? 0 : (row.nightly_price ?? 0),
    currency: row.currency,
    free,
  };
}
