import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { AMENITIES, AmenityName } from '@SharedKernel/Domain/Amenities';

import { IListingQueries, ListingFilters, ListingPlace } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { ListingView, NightlyPrice } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { CancellationPolicy } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { nightsBetween } from '@Contexts/Listings/Domain/Listing/Night';
import { SeasonalPrices } from '@Contexts/Listings/Domain/Listing/SeasonalPrices';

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
  latitude: number | null;
  longitude: number | null;
  weekly_discount_percent: number;
  monthly_discount_percent: number;
  min_notice_days: number;
  max_advance_days: number;
  check_in_days_json: string;
  check_out_days_json: string;
  organisation_id: string | null;
};

/** The listings' read models, read from the table the aggregates are saved to. Created by SqliteListings. */
export class SqliteListingQueries implements IListingQueries {
  constructor(private readonly database: SqliteDatabase) {}

  async findView(id: string): Promise<ListingView | null> {
    const row = this.database.connection.prepare('SELECT * FROM listings WHERE id = ?').get(id) as Row | undefined;
    return row ? toView(row) : null;
  }

  async findIdsByOrganisation(organisationId: string): Promise<string[]> {
    const rows = this.database.connection
      .prepare('SELECT id FROM listings WHERE organisation_id = ? ORDER BY seq')
      .all(organisationId) as { id: string }[];
    return rows.map(row => row.id);
  }

  async findNightlyPrices(listingId: string, from: string, to: string): Promise<NightlyPrice[] | null> {
    const { connection } = this.database;
    const listing = connection.prepare('SELECT nightly_price FROM listings WHERE id = ?').get(listingId) as
      { nightly_price: number } | undefined;
    if (!listing) return null;
    const priced = connection
      .prepare(
        'SELECT night, nightly_price FROM listing_seasonal_prices WHERE listing_id = ? AND night >= ? AND night < ?',
      )
      .all(listingId, from, to) as { night: string; nightly_price: number }[];
    const seasons = SeasonalPrices.fromNights(
      priced.map(each => ({ night: each.night, nightlyPrice: each.nightly_price })),
    );
    return seasons.pricesOf(nightsBetween(from, to), listing.nightly_price);
  }

  async findByHost(hostId: string): Promise<ListingView[]> {
    const rows = this.database.connection
      .prepare('SELECT * FROM listings WHERE host_id = ? ORDER BY seq DESC')
      .all(hostId) as Row[];
    return rows.map(toView);
  }

  async findByHostOrOrganisations(hostId: string, organisationIds: string[]): Promise<ListingView[]> {
    const rows = this.database.connection
      .prepare(
        'SELECT * FROM listings WHERE host_id = ? OR organisation_id IN (SELECT value FROM json_each(?)) ORDER BY seq DESC',
      )
      .all(hostId, JSON.stringify(organisationIds)) as Row[];
    return rows.map(toView);
  }

  async findPublished(place: ListingPlace, guests: number, filters: ListingFilters): Promise<ListingView[]> {
    // The order is the port's: cheapest first, then first published, then id. The city and the amenities are
    // matched in JavaScript so that the city's case folds beyond ASCII, which SQLite's lower() does not, and the
    // amenities are read from their JSON column. The price, the pets and the area are filtered in SQL, where the
    // columns are; a NULL place never satisfies the area's BETWEEN, so a listing with no location is never in one.
    // Filters only remove.
    const params: number[] = [guests];
    const priceClause = filters.maxNightlyPrice === null ? '' : 'AND nightly_price <= ?';
    if (filters.maxNightlyPrice !== null) params.push(filters.maxNightlyPrice);
    const petsClause = filters.petsAllowed ? 'AND pets = 1' : '';
    const areaClause = place.area ? 'AND latitude BETWEEN ? AND ? AND longitude BETWEEN ? AND ?' : '';
    if (place.area) params.push(place.area.south, place.area.north, place.area.west, place.area.east);
    const rows = this.database.connection
      .prepare(
        `SELECT * FROM listings
          WHERE status = 'published' AND capacity >= ? ${priceClause} ${petsClause} ${areaClause}
          ORDER BY nightly_price ASC, first_published_at ASC, id ASC`,
      )
      .all(...params) as Row[];
    const wanted = place.city === null ? null : place.city.toLowerCase();
    return rows
      .map(toView)
      .filter(listing => wanted === null || listing.city.toLowerCase() === wanted)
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
    location:
      row.latitude === null || row.longitude === null ? null : { latitude: row.latitude, longitude: row.longitude },
    discounts: { weeklyPercent: row.weekly_discount_percent, monthlyPercent: row.monthly_discount_percent },
    bookingWindow: { minNoticeDays: row.min_notice_days, maxAdvanceDays: row.max_advance_days },
    arrivalDays: {
      checkInDays: JSON.parse(row.check_in_days_json) as string[],
      checkOutDays: JSON.parse(row.check_out_days_json) as string[],
    },
    organisationId: row.organisation_id,
  };
}

/** The amenities are kept in the order the host gave them, and read in the order of the fixed list. */
function amenitiesInListOrder(names: string[]): string[] {
  return [...names].sort((a, b) => AMENITIES.indexOf(a as AmenityName) - AMENITIES.indexOf(b as AmenityName));
}
