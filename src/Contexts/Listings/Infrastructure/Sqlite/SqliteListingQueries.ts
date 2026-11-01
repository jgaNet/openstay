import { IListingQueries } from '@Contexts/Listings/Application/Ports/IListingQueries';
import { ListingView } from '@Contexts/Listings/Application/ReadModel/ListingView';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

type ViewRow = {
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

const COLUMNS = 'id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy, status';

/** What screens read of listings, from the reader connection: committed rows only. */
export class SqliteListingQueries implements IListingQueries {
  constructor(private readonly db: SqliteDatabase) {}

  async findView(id: string): Promise<ListingView | undefined> {
    const row = this.db.reader.prepare(`SELECT ${COLUMNS} FROM listings WHERE id = ?`).get(id) as ViewRow | undefined;
    return row ? toView(row) : undefined;
  }

  async listByHost(hostId: string): Promise<ListingView[]> {
    const rows = this.db.reader
      .prepare(`SELECT ${COLUMNS} FROM listings WHERE host_id = ? ORDER BY created_at DESC, rowid DESC`)
      .all(hostId) as ViewRow[];
    return rows.map(toView);
  }
}

function toView(row: ViewRow): ListingView {
  return {
    id: row.id,
    hostId: row.host_id,
    title: row.title,
    city: row.city,
    capacity: Number(row.capacity),
    nightlyPrice: Number(row.nightly_price),
    cleaningFee: Number(row.cleaning_fee),
    cancellationPolicy: row.cancellation_policy,
    status: row.status as ListingStatus,
  };
}
