import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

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
export class SqliteListings implements IListings, IListingQueries, IPublishedListings, ITermsOfListings {
  constructor(private database: SqliteDatabase) {
    const connection = database.connection;
    connection.exec(`
      CREATE TABLE IF NOT EXISTS listings (
        id TEXT PRIMARY KEY,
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
        latitude REAL,
        longitude REAL,
        seasonal_prices TEXT NOT NULL DEFAULT '[]',
        discounts TEXT NOT NULL DEFAULT '${DEFAULT_DISCOUNTS}',
        booking_window TEXT NOT NULL DEFAULT '${DEFAULT_BOOKING_WINDOW}',
        arrival_days TEXT NOT NULL DEFAULT '${DEFAULT_ARRIVAL_DAYS}'
      );
      CREATE INDEX IF NOT EXISTS listings_by_host ON listings (host_id, created_at);
    `);

    // A database made before the stay limits and the tourist tax existed takes the defaults a listing has until its host sets them.
    const columns = (connection.prepare('PRAGMA table_info(listings)').all() as { name: string }[]).map(c => c.name);
    if (!columns.includes('min_nights')) {
      connection.exec(`
        ALTER TABLE listings ADD COLUMN min_nights INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE listings ADD COLUMN max_nights INTEGER NOT NULL DEFAULT 365;
      `);
    }
    if (!columns.includes('tourist_tax')) {
      connection.exec('ALTER TABLE listings ADD COLUMN tourist_tax INTEGER NOT NULL DEFAULT 0;');
    }
    // A database made before request to book has every listing instant, which is what a listing is until its host says otherwise (ADR 8).
    if (!columns.includes('booking_mode')) {
      connection.exec("ALTER TABLE listings ADD COLUMN booking_mode TEXT NOT NULL DEFAULT 'instant';");
    }
    // A database made before amenities and house rules has none of either: what a listing has until its host declares them.
    if (!columns.includes('amenities')) {
      connection.exec("ALTER TABLE listings ADD COLUMN amenities TEXT NOT NULL DEFAULT '[]';");
    }
    if (!columns.includes('house_rules')) {
      connection.exec(`ALTER TABLE listings ADD COLUMN house_rules TEXT NOT NULL DEFAULT '${DEFAULT_HOUSE_RULES}';`);
    }
    // A database made before a listing could be placed on the map has none: a listing with no location until its host places it (ADR 18).
    if (!columns.includes('latitude')) {
      connection.exec('ALTER TABLE listings ADD COLUMN latitude REAL; ALTER TABLE listings ADD COLUMN longitude REAL;');
    }
    // A database made before seasonal prices has none: every night at the listing's nightly price (ADR 19).
    if (!columns.includes('seasonal_prices')) {
      connection.exec("ALTER TABLE listings ADD COLUMN seasonal_prices TEXT NOT NULL DEFAULT '[]';");
    }
    // A database made before discounts has none: a listing with no discount until its host sets one (ADR 20).
    if (!columns.includes('discounts')) {
      connection.exec(`ALTER TABLE listings ADD COLUMN discounts TEXT NOT NULL DEFAULT '${DEFAULT_DISCOUNTS}';`);
    }
    // A database made before the booking window has none: a stay may start with no notice and up to a year ahead (ADR 21).
    if (!columns.includes('booking_window')) {
      connection.exec(
        `ALTER TABLE listings ADD COLUMN booking_window TEXT NOT NULL DEFAULT '${DEFAULT_BOOKING_WINDOW}';`,
      );
    }
    // A database made before arrival days has none: a stay may start and end on any day until the host says otherwise (ADR 22).
    if (!columns.includes('arrival_days')) {
      connection.exec(`ALTER TABLE listings ADD COLUMN arrival_days TEXT NOT NULL DEFAULT '${DEFAULT_ARRIVAL_DAYS}';`);
    }
    // A database made before a listing could be moved into an organisation has none: a listing in no organisation (ADR 27).
    if (!columns.includes('organisation_id')) {
      connection.exec('ALTER TABLE listings ADD COLUMN organisation_id TEXT;');
    }
  }

  async load(id: string): Promise<Listing | null> {
    const row = this.database.connection.prepare(`SELECT ${COLUMNS} FROM listings WHERE id = ?`).get(id) as
      ListingRow | undefined;
    return row ? Listing.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(listing: Listing): Promise<IResult<unknown>> {
    const snapshot = listing.toSnapshot();
    const { description, stayLimits } = snapshot;
    const connection = this.database.connection;

    if (snapshot.version === 0) {
      connection
        .prepare(
          `INSERT INTO listings (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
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
        );
      return Result.ok();
    }

    const updated = connection
      .prepare(
        `UPDATE listings SET title = ?, city = ?, capacity = ?, nightly_price = ?, cleaning_fee = ?,
           cancellation_policy = ?, min_nights = ?, max_nights = ?, tourist_tax = ?, status = ?,
           first_published_at = ?, version = ?, booking_mode = ?, amenities = ?, house_rules = ?,
           latitude = ?, longitude = ?, seasonal_prices = ?, discounts = ?,
           booking_window = ?, arrival_days = ?, organisation_id = ?
         WHERE id = ? AND version = ?`,
      )
      .run(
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
      );

    if (updated.changes === 0) {
      return Result.fail(new ConcurrencyConflictException('Listings', 'The listing changed since it was read'));
    }
    return Result.ok();
  }

  async findById(id: string): Promise<ListingReadModel | null> {
    const row = this.database.connection.prepare(`SELECT ${COLUMNS} FROM listings WHERE id = ?`).get(id) as
      ListingRow | undefined;
    return row ? toReadModel(row) : null;
  }

  async findSeasons(id: string): Promise<SeasonFields[]> {
    const row = this.database.connection.prepare('SELECT seasonal_prices FROM listings WHERE id = ?').get(id) as
      { seasonal_prices: string } | undefined;
    return row ? (JSON.parse(row.seasonal_prices) as SeasonFields[]) : [];
  }

  async findTerms(id: string, nights: string[] = []): Promise<TermsOfListing | null> {
    const row = this.database.connection.prepare(`SELECT ${COLUMNS} FROM listings WHERE id = ?`).get(id) as
      ListingRow | undefined;
    if (!row) return null;
    return termsOfRow(row, nights);
  }

  async findOfHost(hostId: string): Promise<TermsOfListing[]> {
    const rows = this.database.connection
      .prepare(`SELECT ${COLUMNS} FROM listings WHERE host_id = ? ORDER BY id`)
      .all(hostId) as ListingRow[];
    return rows.map(row => termsOfRow(row, []));
  }

  async findPublished(criteria: PublishedCriteria): Promise<PublishedListing[]> {
    const { city, area, guests, filter } = criteria;
    // A box is four bounds in the query: a listing with no location has NULL coordinates, and NULL is never between two numbers (ADR 18).
    const inArea = area ? 'AND latitude BETWEEN ? AND ? AND longitude BETWEEN ? AND ?' : '';
    const bounds = area ? boundsOf(area) : [];
    const rows = this.database.connection
      .prepare(
        `SELECT ${COLUMNS} FROM listings WHERE status = ? AND capacity >= ? AND (? IS NULL OR nightly_price <= ?) ${inArea}
         ORDER BY nightly_price ASC, first_published_at ASC, id ASC`,
      )
      .all(
        ListingStatus.PUBLISHED,
        guests,
        filter.maxNightlyPrice ?? null,
        filter.maxNightlyPrice ?? null,
        ...bounds,
      ) as ListingRow[];
    const wanted = city?.toLowerCase();
    return rows
      .filter(row => wanted === undefined || row.city.toLowerCase() === wanted)
      .filter(row => offersAll(JSON.parse(row.amenities) as string[], filter.amenities))
      .filter(row => !filter.pets || (JSON.parse(row.house_rules) as HouseRulesFields).pets)
      .map(row => ({ ...toReadModel(row), firstPublishedAt: row.first_published_at as string }));
  }

  async findByHostOrInOrganisations(hostId: string, organisationIds: string[]): Promise<ListingReadModel[]> {
    // The organisations' listings are the members' own, whatever their permission: a list of ids is bound one by one.
    const marks = organisationIds.map(() => '?').join(', ');
    const inOrganisations = organisationIds.length > 0 ? `OR organisation_id IN (${marks})` : '';
    const rows = this.database.connection
      .prepare(
        `SELECT ${COLUMNS} FROM listings WHERE host_id = ? ${inOrganisations} ORDER BY created_at DESC, rowid DESC`,
      )
      .all(hostId, ...organisationIds) as ListingRow[];
    return rows.map(toReadModel);
  }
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
