import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import { IListingQueries, ListingView } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { ListingRow, listingsTable, toView } from '@Contexts/Listings/Infrastructure/SqliteListingStore';

export class SqliteListingQueries implements IListingQueries {
  constructor(private readonly source: SqliteDataSource) {
    listingsTable(source);
  }

  async findListing(id: string): Promise<ListingView | null> {
    const row = this.source.database.prepare('SELECT * FROM listings WHERE id = ?').get(id) as ListingRow | undefined;
    return row ? toView(row) : null;
  }

  async findByHost(hostId: string): Promise<ListingView[]> {
    // Two listings drafted in the same millisecond keep the order they were stored in.
    const rows = this.source.database
      .prepare('SELECT * FROM listings WHERE host_id = ? ORDER BY drafted_at DESC, rowid DESC')
      .all(hostId) as ListingRow[];
    return rows.map(toView);
  }
}
