import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

import { IListings } from '@Contexts/Listings/Application/Ports/IListings';
import { IListingQueries } from '@Contexts/Listings/Application/Ports/IListingQueries';
import { ListingReadModel } from '@Contexts/Listings/Application/ReadModel/ListingReadModel';
import { CancellationPolicy } from '@Contexts/Listings/Domain/Listing/CancellationPolicy';
import { Listing, ListingSnapshot } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { BookingMode } from '@Contexts/Listings/Domain/Listing/BookingMode';
import { inListOrder } from '@Contexts/Listings/Domain/Listing/Amenities';
import { SeasonalPrices, SeasonFields } from '@Contexts/Listings/Domain/Listing/SeasonalPrices';
import { HouseRules, HouseRulesFields } from '@Contexts/Listings/Domain/Listing/HouseRules';
import { Discounts, DiscountsFields } from '@Contexts/Listings/Domain/Listing/Discounts';
import { BookingWindow, BookingWindowFields } from '@Contexts/Listings/Domain/Listing/BookingWindow';
import { ArrivalDays, ArrivalDaysFields } from '@Contexts/Listings/Domain/Listing/ArrivalDays';
import {
  IPublishedListings,
  PublishedArea,
  PublishedCriteria,
  PublishedListing,
} from '@Contexts/Listings/Domain/Ports/IPublishedListings';
import { ITermsOfListings, TermsOfListing } from '@Contexts/Listings/Domain/Ports/ITermsOfListings';

type ListingRow = {
  id: string;
  host_id: string;
  created_at: string;
  title: string;
  city: string;
  capacity: number;
  nightly_price: number;
  cleaning_fee: number;
  cancellation_policy: string;
  min_nights: number;
  max_nights: number;
  tourist_tax: number;
  status: string;
  first_published_at: string | null;
  version: number;
  booking_mode: string;
  amenities: string;
  house_rules: string;
  latitude: number | null;
  longitude: number | null;
  seasonal_prices: string;
  discounts: string;
  booking_window: string;
  arrival_days: string;
  organisation_id: string | null;
};

const COLUMNS =
  'id, host_id, created_at, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy, min_nights, max_nights, tourist_tax, status, first_published_at, version, booking_mode, amenities, house_rules, latitude, longitude, seasonal_prices, discounts, booking_window, arrival_days, organisation_id';

/** The house rules a listing has until its host declares them, as the table stores them. */
const DEFAULT_HOUSE_RULES = JSON.stringify(HouseRules.defaults().details);

/** The discounts a listing has until its host sets them: none, as the table stores them (ADR 20). */
const DEFAULT_DISCOUNTS = JSON.stringify(Discounts.defaults().details);

/** The booking window a listing has until its host sets it: no notice, a year ahead (ADR 21). */
const DEFAULT_BOOKING_WINDOW = JSON.stringify(BookingWindow.defaults().details);

/** The days a listing's stays may start on and end on until its host sets them: every day (ADR 22). */
const DEFAULT_ARRIVAL_DAYS = JSON.stringify(ArrivalDays.defaults().details);

/**
 * The listings in the application's database: the write side and the read side of one table. A save over a
 * version another writer has moved past updates no row, and is refused as a concurrency conflict (ADR 8).
 */
export class PostgresListings implements IListings, IListingQueries, IPublishedListings, ITermsOfListings {
  constructor(private database: PostgresDatabase) {
    database.declare(
      'CREATE SCHEMA IF NOT EXISTS listings',
      `CREATE TABLE IF NOT EXISTS listings.listings (
        id TEXT PRIMARY KEY,
        seq BIGINT GENERATED ALWAYS AS IDENTITY,
        host_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        title TEXT NOT NULL,
        city TEXT NOT NULL,
        capacity INTEGER NOT NULL,
        nightly_price INTEGER NOT NULL,
        cleaning_fee INTEGER NOT NULL,
        cancellation_policy TEXT NOT NULL,
        min_nights INTEGER NOT NULL DEFAULT 1,
        max_nights INTEGER NOT NULL DEFAULT 365,
        tourist_tax INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        first_published_at TEXT,
        version INTEGER NOT NULL,
        booking_mode TEXT NOT NULL DEFAULT 'instant',
        amenities TEXT NOT NULL DEFAULT '[]',
        house_rules TEXT NOT NULL DEFAULT '${DEFAULT_HOUSE_RULES}',
        latitude DOUBLE PRECISION,
        longitude DOUBLE PRECISION,
        seasonal_prices TEXT NOT NULL DEFAULT '[]',
        discounts TEXT NOT NULL DEFAULT '${DEFAULT_DISCOUNTS}',
        booking_window TEXT NOT NULL DEFAULT '${DEFAULT_BOOKING_WINDOW}',
        arrival_days TEXT NOT NULL DEFAULT '${DEFAULT_ARRIVAL_DAYS}'
      )`,
      'CREATE INDEX IF NOT EXISTS listings_by_host ON listings.listings (host_id, created_at)',
      // A database made before a listing could be moved into an organisation has none: a listing in no organisation (ADR 27).
      'ALTER TABLE listings.listings ADD COLUMN IF NOT EXISTS organisation_id TEXT',
    );
  }

  async loadOfHost(hostId: string): Promise<Listing[]> {
    const { rows } = await this.database.query<ListingRow>(
      `SELECT ${COLUMNS} FROM listings.listings WHERE host_id = $1 AND status <> 'archived' ORDER BY seq`,
      [hostId],
    );
    return rows.map(row => Listing.fromSnapshot(toSnapshot(row)));
  }

  async load(id: string): Promise<Listing | null> {
    const row = await this.row(id);
    return row ? Listing.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(listing: Listing): Promise<IResult<unknown>> {
    const snapshot = listing.toSnapshot();
    const { description, stayLimits } = snapshot;

    if (snapshot.version === 0) {
      await this.database.query(`INSERT INTO listings.listings (${COLUMNS}) VALUES (${placeholders(25)})`, [
        snapshot.id,
        snapshot.hostId,
        snapshot.createdAt,
        description.title,
        description.city,
        description.capacity,
        description.nightlyPrice,
        description.cleaningFee,
        description.cancellationPolicy,
        stayLimits.minNights,
        stayLimits.maxNights,
        snapshot.touristTax,
        snapshot.status,
        snapshot.firstPublishedAt,
        snapshot.version + 1,
        snapshot.bookingMode,
        JSON.stringify(snapshot.amenities),
        JSON.stringify(snapshot.houseRules),
        snapshot.location?.latitude ?? null,
        snapshot.location?.longitude ?? null,
        JSON.stringify(snapshot.seasonalPrices),
        JSON.stringify(snapshot.discounts),
        JSON.stringify(snapshot.bookingWindow),
        JSON.stringify(snapshot.arrivalDays),
        snapshot.organisationId,
      ]);
      return Result.ok();
    }

    const updated = await this.database.query(
      `UPDATE listings.listings SET title = $1, city = $2, capacity = $3, nightly_price = $4, cleaning_fee = $5,
         cancellation_policy = $6, min_nights = $7, max_nights = $8, tourist_tax = $9, status = $10,
         first_published_at = $11, version = $12, booking_mode = $13, amenities = $14, house_rules = $15,
         latitude = $16, longitude = $17, seasonal_prices = $18, discounts = $19,
         booking_window = $20, arrival_days = $21, organisation_id = $22
       WHERE id = $23 AND version = $24`,
      [
        description.title,
        description.city,
        description.capacity,
        description.nightlyPrice,
        description.cleaningFee,
        description.cancellationPolicy,
        stayLimits.minNights,
        stayLimits.maxNights,
        snapshot.touristTax,
        snapshot.status,
        snapshot.firstPublishedAt,
        snapshot.version + 1,
        snapshot.bookingMode,
        JSON.stringify(snapshot.amenities),
        JSON.stringify(snapshot.houseRules),
        snapshot.location?.latitude ?? null,
        snapshot.location?.longitude ?? null,
        JSON.stringify(snapshot.seasonalPrices),
        JSON.stringify(snapshot.discounts),
        JSON.stringify(snapshot.bookingWindow),
        JSON.stringify(snapshot.arrivalDays),
        snapshot.organisationId,
        snapshot.id,
        snapshot.version,
      ],
    );

    if (updated.rowCount === 0) {
      return Result.fail(new ConcurrencyConflictException('Listings', 'The listing changed since it was read'));
    }
    return Result.ok();
  }

  async findById(id: string): Promise<ListingReadModel | null> {
    const row = await this.row(id);
    return row ? toReadModel(row) : null;
  }

  async findSeasons(id: string): Promise<SeasonFields[]> {
    const { rows } = await this.database.query<{ seasonal_prices: string }>(
      'SELECT seasonal_prices FROM listings.listings WHERE id = $1',
      [id],
    );
    const row = rows[0];
    return row ? (JSON.parse(row.seasonal_prices) as SeasonFields[]) : [];
  }

  async findTerms(id: string, nights: string[] = []): Promise<TermsOfListing | null> {
    const row = await this.row(id);
    if (!row) return null;
    return termsOfRow(row, nights);
  }

  async findOfHost(hostId: string): Promise<TermsOfListing[]> {
    const { rows } = await this.database.query<ListingRow>(
      `SELECT ${COLUMNS} FROM listings.listings WHERE host_id = $1 ORDER BY id COLLATE "C"`,
      [hostId],
    );
    return rows.map(row => termsOfRow(row, []));
  }

  async findPublished(criteria: PublishedCriteria): Promise<PublishedListing[]> {
    const { city, area, guests, filter } = criteria;
    // A box is four bounds in the query: a listing with no location has NULL coordinates, and NULL is never between two numbers (ADR 18).
    const inArea = area ? 'AND latitude BETWEEN $4 AND $5 AND longitude BETWEEN $6 AND $7' : '';
    const bounds = area ? boundsOf(area) : [];
    const { rows } = await this.database.query<ListingRow>(
      `SELECT ${COLUMNS} FROM listings.listings WHERE status = $1 AND capacity >= $2 AND ($3::integer IS NULL OR nightly_price <= $3::integer) ${inArea}
       ORDER BY nightly_price ASC, first_published_at COLLATE "C" ASC, id COLLATE "C" ASC`,
      [ListingStatus.PUBLISHED, guests, filter.maxNightlyPrice ?? null, ...bounds],
    );
    const wanted = city?.toLowerCase();
    return rows
      .filter(row => wanted === undefined || row.city.toLowerCase() === wanted)
      .filter(row => offersAll(JSON.parse(row.amenities) as string[], filter.amenities))
      .filter(row => !filter.pets || (JSON.parse(row.house_rules) as HouseRulesFields).pets)
      .map(row => ({ ...toReadModel(row), firstPublishedAt: row.first_published_at as string }));
  }

  async findByHostOrInOrganisations(hostId: string, organisationIds: string[]): Promise<ListingReadModel[]> {
    // The organisations' listings are the members' own, whatever their permission: a list of ids is bound one by one.
    const marks = organisationIds.map((_, index) => `$${index + 2}`).join(', ');
    const inOrganisations = organisationIds.length > 0 ? `OR organisation_id IN (${marks})` : '';
    const { rows } = await this.database.query<ListingRow>(
      `SELECT ${COLUMNS} FROM listings.listings WHERE host_id = $1 ${inOrganisations} ORDER BY created_at COLLATE "C" DESC, seq DESC`,
      [hostId, ...organisationIds],
    );
    return rows.map(toReadModel);
  }

  private async row(id: string): Promise<ListingRow | undefined> {
    const { rows } = await this.database.query<ListingRow>(`SELECT ${COLUMNS} FROM listings.listings WHERE id = $1`, [
      id,
    ]);
    return rows[0];
  }
}

/** The placeholders of an insert: $1, $2, ... $n. */
function placeholders(count: number): string {
  return Array.from({ length: count }, (_, index) => `$${index + 1}`).join(', ');
}

/** A listing's terms as another context reads them, with the price of each night asked for (ADR 19). */
function termsOfRow(row: ListingRow, nights: string[]): TermsOfListing {
  const seasons = SeasonalPrices.create(JSON.parse(row.seasonal_prices) as SeasonFields[]);
  if (seasons.isFailure()) throw new Error(`Corrupted seasonal prices of listing ${row.id}`);
  return {
    id: row.id,
    hostId: row.host_id,
    organisationId: row.organisation_id,
    nightPrices: seasons.data.pricesOf(nights, row.nightly_price),
    status: row.status as ListingStatus,
    capacity: row.capacity,
    nightlyPrice: row.nightly_price,
    cleaningFee: row.cleaning_fee,
    cancellationPolicy: row.cancellation_policy as CancellationPolicy,
    touristTax: row.tourist_tax,
    city: row.city,
    minNights: row.min_nights,
    maxNights: row.max_nights,
    bookingMode: row.booking_mode as BookingMode,
    houseRules: JSON.parse(row.house_rules) as HouseRulesFields,
    discounts: JSON.parse(row.discounts) as DiscountsFields,
    bookingWindow: JSON.parse(row.booking_window) as BookingWindowFields,
    arrivalDays: JSON.parse(row.arrival_days) as ArrivalDaysFields,
  };
}

function toSnapshot(row: ListingRow): ListingSnapshot {
  return {
    id: row.id,
    hostId: row.host_id,
    createdAt: row.created_at,
    description: {
      title: row.title,
      city: row.city,
      capacity: row.capacity,
      nightlyPrice: row.nightly_price,
      cleaningFee: row.cleaning_fee,
      cancellationPolicy: row.cancellation_policy,
    },
    stayLimits: { minNights: row.min_nights, maxNights: row.max_nights },
    touristTax: row.tourist_tax,
    amenities: JSON.parse(row.amenities) as string[],
    houseRules: JSON.parse(row.house_rules) as HouseRulesFields,
    status: row.status,
    bookingMode: row.booking_mode,
    firstPublishedAt: row.first_published_at,
    location: toLocation(row),
    seasonalPrices: JSON.parse(row.seasonal_prices) as SeasonFields[],
    discounts: JSON.parse(row.discounts) as DiscountsFields,
    bookingWindow: JSON.parse(row.booking_window) as BookingWindowFields,
    arrivalDays: JSON.parse(row.arrival_days) as ArrivalDaysFields,
    organisationId: row.organisation_id,
    version: row.version,
  };
}

function toReadModel(row: ListingRow): ListingReadModel {
  return {
    id: row.id,
    hostId: row.host_id,
    title: row.title,
    city: row.city,
    capacity: row.capacity,
    nightlyPrice: row.nightly_price,
    cleaningFee: row.cleaning_fee,
    cancellationPolicy: row.cancellation_policy as CancellationPolicy,
    minNights: row.min_nights,
    maxNights: row.max_nights,
    touristTax: row.tourist_tax,
    amenities: inListOrder(JSON.parse(row.amenities) as string[]),
    houseRules: JSON.parse(row.house_rules) as HouseRulesFields,
    discounts: JSON.parse(row.discounts) as DiscountsFields,
    bookingWindow: JSON.parse(row.booking_window) as BookingWindowFields,
    arrivalDays: JSON.parse(row.arrival_days) as ArrivalDaysFields,
    status: row.status as ListingStatus,
    bookingMode: row.booking_mode as BookingMode,
    location: toLocation(row),
    organisationId: row.organisation_id,
  };
}

/** Where the listing is on the map, or null until its host places it. */
function toLocation(row: ListingRow): { latitude: number; longitude: number } | null {
  if (row.latitude === null || row.longitude === null) return null;
  return { latitude: row.latitude, longitude: row.longitude };
}

/** The four bounds of a box, in the order the query takes them: the south, the north, the west, the east. */
function boundsOf(area: PublishedArea): number[] {
  return [area.south, area.north, area.west, area.east];
}

/** Whether a listing's amenities include every one the search asked for. */
function offersAll(offered: string[], wanted: string[]): boolean {
  return wanted.every(amenity => offered.includes(amenity));
}
