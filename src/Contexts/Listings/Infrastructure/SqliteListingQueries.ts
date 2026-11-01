import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { AMENITIES, AmenityName } from '@SharedKernel/Domain/Amenities';

import { IListingQueries, ListingFilters } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { ListingView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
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
  min_nights: number;
  max_nights: number;
  tourist_tax: number;
  booking_mode: string;
  amenities_json: string;
  pets: number;
  smoking: number;
  events: number;
  check_in_from: string;
  check_out_before: string;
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

  async findPublishedInCity(city: string, guests: number, filters: ListingFilters): Promise<ListingView[]> {
    // The order is the port's: cheapest first, then first published, then id. The city and the amenities are
    // matched in JavaScript so that the city's case folds beyond ASCII, which SQLite's lower() does not, and the
    // amenities are read from their JSON column. The price and the pets are filtered in SQL. Filters only remove.
    const params: number[] = [guests];
    const priceClause = filters.maxNightlyPrice === null ? '' : 'AND nightly_price <= ?';
    if (filters.maxNightlyPrice !== null) params.push(filters.maxNightlyPrice);
    const petsClause = filters.petsAllowed ? 'AND pets = 1' : '';
    const rows = this.database.connection
      .prepare(
        `SELECT * FROM listings
          WHERE status = 'published' AND capacity >= ? ${priceClause} ${petsClause}
          ORDER BY nightly_price ASC, first_published_at ASC, id ASC`,
      )
      .all(...params) as Row[];
    const wanted = city.toLowerCase();
    return rows
      .map(toView)
      .filter(listing => listing.city.toLowerCase() === wanted)
      .filter(listing => filters.amenities.every(name => listing.amenities.includes(name)));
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
    minNights: row.min_nights,
    maxNights: row.max_nights,
    touristTax: row.tourist_tax,
    bookingMode: row.booking_mode,
    amenities: amenitiesInListOrder(JSON.parse(row.amenities_json) as string[]),
    houseRules: {
      pets: row.pets === 1,
      smoking: row.smoking === 1,
      events: row.events === 1,
      checkInFrom: row.check_in_from,
      checkOutBefore: row.check_out_before,
    },
  };
}

/** The amenities are kept in the order the host gave them, and read in the order of the fixed list. */
function amenitiesInListOrder(names: string[]): string[] {
  return [...names].sort((a, b) => AMENITIES.indexOf(a as AmenityName) - AMENITIES.indexOf(b as AmenityName));
}
