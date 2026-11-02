import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { Listing, ListingSnapshot } from '@Contexts/Listings/Domain/Listing/Listing';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { PricedNight } from '@Contexts/Listings/Domain/Listing/SeasonalPrices';

/** `seq` is the order the listings were created in: the host's list reads it newest first. */
export const LISTINGS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS listings (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    host_id TEXT NOT NULL,
    title TEXT NOT NULL,
    city TEXT NOT NULL,
    capacity INTEGER NOT NULL,
    nightly_price INTEGER NOT NULL,
    cleaning_fee INTEGER NOT NULL,
    cancellation_policy TEXT NOT NULL,
    status TEXT NOT NULL,
    first_published_at TEXT,
    min_nights INTEGER NOT NULL DEFAULT 1,
    max_nights INTEGER NOT NULL DEFAULT 365,
    tourist_tax INTEGER NOT NULL DEFAULT 0,
    booking_mode TEXT NOT NULL DEFAULT 'instant',
    amenities_json TEXT NOT NULL DEFAULT '[]',
    pets INTEGER NOT NULL DEFAULT 0,
    smoking INTEGER NOT NULL DEFAULT 0,
    events INTEGER NOT NULL DEFAULT 0,
    check_in_from TEXT NOT NULL DEFAULT '15:00',
    check_out_before TEXT NOT NULL DEFAULT '11:00',
    latitude REAL,
    longitude REAL,
    weekly_discount_percent INTEGER NOT NULL DEFAULT 0,
    monthly_discount_percent INTEGER NOT NULL DEFAULT 0,
    min_notice_days INTEGER NOT NULL DEFAULT 0,
    max_advance_days INTEGER NOT NULL DEFAULT 365,
    check_in_days_json TEXT NOT NULL DEFAULT '["monday","tuesday","wednesday","thursday","friday","saturday","sunday"]',
    check_out_days_json TEXT NOT NULL DEFAULT '["monday","tuesday","wednesday","thursday","friday","saturday","sunday"]',
    organisation_id TEXT,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS listings_by_host ON listings (host_id, seq);
  CREATE TABLE IF NOT EXISTS listing_seasonal_prices (
    listing_id TEXT NOT NULL REFERENCES listings (id),
    night TEXT NOT NULL,
    nightly_price INTEGER NOT NULL,
    PRIMARY KEY (listing_id, night)
  );
`;

/** The stay limits came after the first listings: a database made before them gets the unset limits, 1 and 365. */
const STAY_LIMITS_COLUMNS = `
  ALTER TABLE listings ADD COLUMN min_nights INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE listings ADD COLUMN max_nights INTEGER NOT NULL DEFAULT 365;
`;

/** The tourist tax came after the stay limits: a database made before it gets no tax, 0, until its host declares one. */
const TOURIST_TAX_COLUMN = `ALTER TABLE listings ADD COLUMN tourist_tax INTEGER NOT NULL DEFAULT 0;`;

/** The booking mode came last: a database made before it gets `instant`, the mode every listing has until its host sets one. */
const BOOKING_MODE_COLUMN = `ALTER TABLE listings ADD COLUMN booking_mode TEXT NOT NULL DEFAULT 'instant';`;

/** The location came after the house rules: a database made before it gets no place, `NULL`, until its host places the listing. */
const LOCATION_COLUMNS = `
  ALTER TABLE listings ADD COLUMN latitude REAL;
  ALTER TABLE listings ADD COLUMN longitude REAL;
`;

/** The discounts came after the location: a database made before them gets no discount, 0 and 0, until its host sets them. */
const DISCOUNTS_COLUMNS = `
  ALTER TABLE listings ADD COLUMN weekly_discount_percent INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE listings ADD COLUMN monthly_discount_percent INTEGER NOT NULL DEFAULT 0;
`;

/** The booking window came after the discounts: a database made before it gets 0 and 365, the window every listing has until its host sets one. */
const BOOKING_WINDOW_COLUMNS = `
  ALTER TABLE listings ADD COLUMN min_notice_days INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE listings ADD COLUMN max_advance_days INTEGER NOT NULL DEFAULT 365;
`;

/** The arrival days came last: a database made before them gets every day, for a start and for an end, until its host sets them. */
const ARRIVAL_DAYS_COLUMNS = `
  ALTER TABLE listings ADD COLUMN check_in_days_json TEXT NOT NULL DEFAULT '["monday","tuesday","wednesday","thursday","friday","saturday","sunday"]';
  ALTER TABLE listings ADD COLUMN check_out_days_json TEXT NOT NULL DEFAULT '["monday","tuesday","wednesday","thursday","friday","saturday","sunday"]';
`;

/** The organisation came last: a database made before it gets no organisation, `NULL`, for every listing, until its host moves it into one. */
const ORGANISATION_COLUMN = `ALTER TABLE listings ADD COLUMN organisation_id TEXT;`;

/** The amenities and the house rules came before it: a database made before them gets none, and the unset rules: 15:00 and 11:00. */
const AMENITIES_AND_HOUSE_RULES_COLUMNS = `
  ALTER TABLE listings ADD COLUMN amenities_json TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE listings ADD COLUMN pets INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE listings ADD COLUMN smoking INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE listings ADD COLUMN events INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE listings ADD COLUMN check_in_from TEXT NOT NULL DEFAULT '15:00';
  ALTER TABLE listings ADD COLUMN check_out_before TEXT NOT NULL DEFAULT '11:00';
`;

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
  first_published_at: string | null;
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
  version: number;
};

/**
 * The listings in the database. The version is the optimistic-concurrency check (ADR 8): a listing read at
 * version n is stored at n + 1 only if its row is still at n, and otherwise the save is a conflict the
 * handler re-decides.
 */
export class SqliteListings implements IListingRepository {
  constructor(private readonly database: SqliteDatabase) {
    const { connection } = database;
    connection.exec(LISTINGS_SCHEMA);
    const columns = (connection.prepare('PRAGMA table_info(listings)').all() as { name: string }[]).map(c => c.name);
    if (!columns.includes('min_nights')) connection.exec(STAY_LIMITS_COLUMNS);
    if (!columns.includes('tourist_tax')) connection.exec(TOURIST_TAX_COLUMN);
    if (!columns.includes('booking_mode')) connection.exec(BOOKING_MODE_COLUMN);
    if (!columns.includes('amenities_json')) connection.exec(AMENITIES_AND_HOUSE_RULES_COLUMNS);
    if (!columns.includes('latitude')) connection.exec(LOCATION_COLUMNS);
    if (!columns.includes('weekly_discount_percent')) connection.exec(DISCOUNTS_COLUMNS);
    if (!columns.includes('min_notice_days')) connection.exec(BOOKING_WINDOW_COLUMNS);
    if (!columns.includes('check_in_days_json')) connection.exec(ARRIVAL_DAYS_COLUMNS);
    if (!columns.includes('organisation_id')) connection.exec(ORGANISATION_COLUMN);
  }

  async findById(id: string): Promise<Listing | null> {
    const { connection } = this.database;
    const row = connection.prepare('SELECT * FROM listings WHERE id = ?').get(id) as Row | undefined;
    if (!row) return null;
    const seasonal = connection
      .prepare('SELECT night, nightly_price FROM listing_seasonal_prices WHERE listing_id = ? ORDER BY night')
      .all(id) as { night: string; nightly_price: number }[];
    return Listing.fromSnapshot({
      ...toSnapshot(row),
      seasonalPrices: seasonal.map(each => ({ night: each.night, nightlyPrice: each.nightly_price })),
    });
  }

  async save(listing: Listing): Promise<IResult<undefined>> {
    const { connection } = this.database;
    const s = listing.toSnapshot();

    if (listing.version === 0) {
      connection
        .prepare(
          'INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy, status, first_published_at, min_nights, max_nights, tourist_tax, booking_mode, amenities_json, pets, smoking, events, check_in_from, check_out_before, latitude, longitude, weekly_discount_percent, monthly_discount_percent, min_notice_days, max_advance_days, check_in_days_json, check_out_days_json, organisation_id, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run(
          s.id,
          s.hostId,
          s.title,
          s.city,
          s.capacity,
          s.nightlyPrice,
          s.cleaningFee,
          s.cancellationPolicy,
          s.status,
          s.firstPublishedAt,
          s.minNights,
          s.maxNights,
          s.touristTax,
          s.bookingMode,
          JSON.stringify(s.amenities),
          ...houseRulesColumns(s.houseRules),
          ...locationColumns(s.location),
          s.discounts.weeklyPercent,
          s.discounts.monthlyPercent,
          s.bookingWindow.minNoticeDays,
          s.bookingWindow.maxAdvanceDays,
          JSON.stringify(s.arrivalDays.checkInDays),
          JSON.stringify(s.arrivalDays.checkOutDays),
          s.organisationId,
          1,
        );
      writeSeasonalPrices(connection, s.id, s.seasonalPrices, { replace: false });
      return Result.ok();
    }

    const { changes } = connection
      .prepare(
        'UPDATE listings SET title = ?, city = ?, capacity = ?, nightly_price = ?, cleaning_fee = ?, cancellation_policy = ?, status = ?, first_published_at = ?, min_nights = ?, max_nights = ?, tourist_tax = ?, booking_mode = ?, amenities_json = ?, pets = ?, smoking = ?, events = ?, check_in_from = ?, check_out_before = ?, latitude = ?, longitude = ?, weekly_discount_percent = ?, monthly_discount_percent = ?, min_notice_days = ?, max_advance_days = ?, check_in_days_json = ?, check_out_days_json = ?, organisation_id = ?, version = ? WHERE id = ? AND version = ?',
      )
      .run(
        s.title,
        s.city,
        s.capacity,
        s.nightlyPrice,
        s.cleaningFee,
        s.cancellationPolicy,
        s.status,
        s.firstPublishedAt,
        s.minNights,
        s.maxNights,
        s.touristTax,
        s.bookingMode,
        JSON.stringify(s.amenities),
        ...houseRulesColumns(s.houseRules),
        ...locationColumns(s.location),
        s.discounts.weeklyPercent,
        s.discounts.monthlyPercent,
        s.bookingWindow.minNoticeDays,
        s.bookingWindow.maxAdvanceDays,
        JSON.stringify(s.arrivalDays.checkInDays),
        JSON.stringify(s.arrivalDays.checkOutDays),
        s.organisationId,
        listing.version + 1,
        s.id,
        listing.version,
      );

    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Listings', 'The listing changed since it was read', { id: s.id }),
      );
    }
    writeSeasonalPrices(connection, s.id, s.seasonalPrices, { replace: true });
    return Result.ok();
  }
}

/**
 * The priced nights of a listing, one row each. Saved with the listing and in the same unit of work: a save that
 * the version check refuses writes none of them. A listing already stored has its rows replaced by the ones it holds.
 */
function writeSeasonalPrices(
  connection: SqliteDatabase['connection'],
  listingId: string,
  nights: PricedNight[],
  { replace }: { replace: boolean },
): void {
  if (replace) connection.prepare('DELETE FROM listing_seasonal_prices WHERE listing_id = ?').run(listingId);
  const insert = connection.prepare(
    'INSERT INTO listing_seasonal_prices (listing_id, night, nightly_price) VALUES (?, ?, ?)',
  );
  for (const each of nights) insert.run(listingId, each.night, each.nightlyPrice);
}

function toSnapshot(row: Row): Omit<ListingSnapshot, 'seasonalPrices'> {
  return {
    id: row.id,
    hostId: row.host_id,
    title: row.title,
    city: row.city,
    capacity: row.capacity,
    nightlyPrice: row.nightly_price,
    cleaningFee: row.cleaning_fee,
    cancellationPolicy: row.cancellation_policy,
    status: row.status,
    firstPublishedAt: row.first_published_at,
    minNights: row.min_nights,
    maxNights: row.max_nights,
    touristTax: row.tourist_tax,
    bookingMode: row.booking_mode,
    amenities: JSON.parse(row.amenities_json) as string[],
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
    version: row.version,
  };
}

/** The place as the two columns that keep it: both `NULL` until the host places the listing. */
function locationColumns(location: ListingSnapshot['location']): [number | null, number | null] {
  return location ? [location.latitude, location.longitude] : [null, null];
}

/** The house rules as the five columns that keep them, flags as 0 or 1. */
function houseRulesColumns(rules: ListingSnapshot['houseRules']): [number, number, number, string, string] {
  return [rules.pets ? 1 : 0, rules.smoking ? 1 : 0, rules.events ? 1 : 0, rules.checkInFrom, rules.checkOutBefore];
}
