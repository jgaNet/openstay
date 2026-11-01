import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { IListingQueries } from '@Contexts/Listings/Application/Ports/IListingQueries';
import { ListingView } from '@Contexts/Listings/Application/ReadModel/ListingViews';
import { CancellationPolicy } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

type Row = {
  id: string;
  host_id: string;
  title: string;
  city: string;
  capacity: number;
  nightly_price: number;
  cleaning_fee: number;
  cancellation_policy: string;
  status: string;
};

/** The listings' read models, read from the table the aggregates are saved to. Created by SqliteListings. */
export class SqliteListingQueries implements IListingQueries {
  constructor(private readonly database: SqliteDatabase) {}

  async findView(id: string): Promise<ListingView | null> {
    const row = this.database.connection.prepare('SELECT * FROM listings WHERE id = ?').get(id) as Row | undefined;
    return row ? toView(row) : null;
  }

  async findByHost(hostId: string): Promise<ListingView[]> {
    const rows = this.database.connection
      .prepare('SELECT * FROM listings WHERE host_id = ? ORDER BY seq DESC')
      .all(hostId) as Row[];
    return rows.map(toView);
  }
}

function toView(row: Row): ListingView {
  return {
    id: row.id,
    hostId: row.host_id,
    title: row.title,
    city: row.city,
    capacity: row.capacity,
    nightlyPrice: row.nightly_price,
    cleaningFee: row.cleaning_fee,
    cancellationPolicy: row.cancellation_policy as CancellationPolicy,
    status: row.status as ListingStatus,
  };
}
