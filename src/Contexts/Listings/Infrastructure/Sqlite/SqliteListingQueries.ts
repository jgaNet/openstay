import { IListingQueries } from '@Contexts/Listings/Application/Ports/IListingQueries';
import { ListingView } from '@Contexts/Listings/Application/ReadModel/ListingView';
import {
  IPublishedListingQueries,
  PublishedListing,
} from '@Contexts/Listings/Domain/Listing/Ports/IPublishedListingQueries';
import { IListingTermsQueries, ListingTermsRecord } from '@Contexts/Listings/Domain/Listing/Ports/IListingTermsQueries';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { seenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';
import { inCatalogueOrder } from '@Contexts/Listings/Domain/Listing/Amenities';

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
  min_nights: number;
  max_nights: number;
  tourist_tax: number;
  booking_mode: string;
  amenities: string;
  house_pets: number;
  house_smoking: number;
  house_events: number;
  house_check_in_from: string;
  house_check_out_before: string;
};

const COLUMNS =
  'id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy, status, min_nights, max_nights, tourist_tax, booking_mode, amenities, house_pets, house_smoking, house_events, house_check_in_from, house_check_out_before';

/** What screens read of listings, from the reader connection: committed rows only. */
export class SqliteListingQueries implements IListingQueries, IPublishedListingQueries, IListingTermsQueries {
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

  /**
   * The terms of one listing, when the caller sees it (seenBy, the same rule as the listing's own page): the rule
   * is asked here, in Listings, so the asking context never copies it.
   */
  async visibleTerms(id: string, callerId: string | undefined): Promise<ListingTermsRecord | undefined> {
    const row = this.db.reader.prepare(`SELECT ${COLUMNS} FROM listings WHERE id = ?`).get(id) as ViewRow | undefined;
    if (!row) return undefined;
    const view = toView(row);
    return seenBy(view, callerId) ? view : undefined;
  }

  /**
   * The order is kept by the query itself (the lowest price, then the first publication, then the id), and
   * the city is folded in code: SQLite folds only ASCII case, and a city is written in any alphabet.
   */
  async publishedIn(city: string, guests: number): Promise<PublishedListing[]> {
    const wanted = foldCase(city);
    const rows = this.db.reader
      .prepare(
        `SELECT ${COLUMNS} FROM listings
         WHERE status = ? AND capacity >= ?
         ORDER BY nightly_price ASC, first_published_at ASC, id ASC`,
      )
      .all(ListingStatus.PUBLISHED, guests) as ViewRow[];
    return rows.filter(row => foldCase(row.city) === wanted).map(toView);
  }
}

function foldCase(text: string): string {
  return text.normalize('NFC').toLocaleLowerCase('en-US');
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
    minNights: Number(row.min_nights),
    maxNights: Number(row.max_nights),
    touristTax: Number(row.tourist_tax),
    bookingMode: row.booking_mode,
    amenities: inCatalogueOrder(JSON.parse(row.amenities) as string[]),
    houseRules: {
      pets: Number(row.house_pets) === 1,
      smoking: Number(row.house_smoking) === 1,
      events: Number(row.house_events) === 1,
      checkInFrom: row.house_check_in_from,
      checkOutBefore: row.house_check_out_before,
    },
  };
}
