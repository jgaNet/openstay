import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { settleBookings } from '../bookings/lapse';
import { transaction } from '../database';
import { expireHolds, heldNightsOf, isNightHeld } from '../holds/hold-store';
import type { StayLimits } from './calendar';
import { todayUtc } from './dates';
import { type ArrivalDays, type DayOfWeek, dayOfWeekOf } from './arrival-days';
import type { BookingWindow } from './booking-window';
import type { Discounts } from './discounts';
import { Amenity, AMENITIES } from './amenities';
import type { Location } from './location';
import { HouseRules } from './house-rules';
import { BookingMode, CancellationPolicy, Listing, ListingDescription, ListingStatus } from './listing';
import type { ListingSearch } from './listing-search';

interface ListingRow {
  id: string;
  host_id: string;
  title: string;
  city: string;
  capacity: number;
  nightly_price: number;
  cleaning_fee: number;
  cancellation_policy: CancellationPolicy;
  status: ListingStatus;
  min_nights: number;
  max_nights: number;
  tourist_tax: number;
  booking_mode: BookingMode;
  amenities: string;
  house_rules: string;
  weekly_discount_percent: number;
  monthly_discount_percent: number;
  min_notice_days: number;
  max_advance_days: number;
  check_in_days: string;
  check_out_days: string;
  latitude: number | null;
  longitude: number | null;
  organisation_id: string | null;
}

function toListing(row: ListingRow): Listing {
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
    minNights: row.min_nights,
    maxNights: row.max_nights,
    touristTax: row.tourist_tax,
    bookingMode: row.booking_mode,
    amenities: JSON.parse(row.amenities) as Amenity[],
    houseRules: JSON.parse(row.house_rules) as HouseRules,
    discounts: { weeklyPercent: row.weekly_discount_percent, monthlyPercent: row.monthly_discount_percent },
    bookingWindow: { minNoticeDays: row.min_notice_days, maxAdvanceDays: row.max_advance_days },
    arrivalDays: {
      checkInDays: JSON.parse(row.check_in_days) as DayOfWeek[],
      checkOutDays: JSON.parse(row.check_out_days) as DayOfWeek[],
    },
    location:
      row.latitude === null || row.longitude === null ? null : { latitude: row.latitude, longitude: row.longitude },
    organisationId: row.organisation_id,
  };
}

/** Reads and writes listings in the database. A new listing is a draft. */
export class ListingStore {
  constructor(
    private readonly db: DatabaseSync,
    private readonly paymentTtlSeconds: number,
  ) {}

  /**
   * Runs `work` in one write transaction, so that what it checks about the listings and their nights is still true when it
   * writes. Nothing it writes is kept if it throws.
   */
  transaction<T>(work: () => T): T {
    return transaction(this.db, work);
  }

  create(hostId: string, description: ListingDescription): string {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)`,
      )
      .run(
        id,
        hostId,
        description.title,
        description.city,
        description.capacity,
        description.nightlyPrice,
        description.cleaningFee,
        description.cancellationPolicy,
        new Date().toISOString(),
      );
    return id;
  }

  find(id: string): Listing | undefined {
    const row = this.db.prepare('SELECT * FROM listings WHERE id = ?').get(id) as ListingRow | undefined;
    return row && toListing(row);
  }

  replaceDescription(id: string, description: ListingDescription): void {
    this.db
      .prepare(
        'UPDATE listings SET title = ?, city = ?, capacity = ?, nightly_price = ?, cleaning_fee = ?, cancellation_policy = ? WHERE id = ?',
      )
      .run(
        description.title,
        description.city,
        description.capacity,
        description.nightlyPrice,
        description.cleaningFee,
        description.cancellationPolicy,
        id,
      );
  }

  /** Sets the status. The first publication is kept: a listing suspended and published again keeps its place in the search. */
  setStatus(id: string, status: ListingStatus): void {
    this.db
      .prepare('UPDATE listings SET status = ?, published_at = COALESCE(published_at, ?) WHERE id = ?')
      .run(status, status === 'published' ? new Date().toISOString() : null, id);
  }

  /** Records the stay limits of a listing. */
  setStayLimits(id: string, limits: StayLimits): void {
    this.db
      .prepare('UPDATE listings SET min_nights = ?, max_nights = ? WHERE id = ?')
      .run(limits.minNights, limits.maxNights, id);
  }

  /** Records how a stay of the listing is booked. A request already made stays a request. */
  setBookingMode(id: string, mode: BookingMode): void {
    this.db.prepare('UPDATE listings SET booking_mode = ? WHERE id = ?').run(mode, id);
  }

  /** Records the tourist tax per guest and per night, in cents. */
  setTouristTax(id: string, perGuestPerNight: number): void {
    this.db.prepare('UPDATE listings SET tourist_tax = ? WHERE id = ?').run(perGuestPerNight, id);
  }

  /** Records the long-stay discounts of a listing, both at once. */
  setDiscounts(id: string, discounts: Discounts): void {
    this.db
      .prepare('UPDATE listings SET weekly_discount_percent = ?, monthly_discount_percent = ? WHERE id = ?')
      .run(discounts.weeklyPercent, discounts.monthlyPercent, id);
  }

  /** Records the booking window of a listing, both values at once. */
  setBookingWindow(id: string, window: BookingWindow): void {
    this.db
      .prepare('UPDATE listings SET min_notice_days = ?, max_advance_days = ? WHERE id = ?')
      .run(window.minNoticeDays, window.maxAdvanceDays, id);
  }

  /** Records the days a stay of a listing may start on and end on, both lists at once, each in the order of the week. */
  setArrivalDays(id: string, days: ArrivalDays): void {
    this.db
      .prepare('UPDATE listings SET check_in_days = ?, check_out_days = ? WHERE id = ?')
      .run(JSON.stringify(days.checkInDays), JSON.stringify(days.checkOutDays), id);
  }

  /** Replaces the amenities of a listing. They are kept in the order of `AMENITIES`. */
  setAmenities(id: string, amenities: readonly Amenity[]): void {
    const ordered = AMENITIES.filter(amenity => amenities.includes(amenity));
    this.db.prepare('UPDATE listings SET amenities = ? WHERE id = ?').run(JSON.stringify(ordered), id);
  }

  /** Records where a listing is. It is placed again, and the place it had before is gone. */
  setLocation(id: string, location: Location): void {
    this.db
      .prepare('UPDATE listings SET latitude = ?, longitude = ? WHERE id = ?')
      .run(location.latitude, location.longitude, id);
  }

  /** Replaces the house rules of a listing. */
  setHouseRules(id: string, rules: HouseRules): void {
    this.db.prepare('UPDATE listings SET house_rules = ? WHERE id = ?').run(JSON.stringify(rules), id);
  }

  /**
   * Blocks each of `nights` (dates written `YYYY-MM-DD`) in each of the listings `ids`. A night already blocked stays
   * blocked. If any of the listings has a night that is booked, or held by a traveller, nothing is blocked in any of them,
   * and this answers which of the two it is. Call it inside `transaction` when the listings were checked first.
   */
  blockNightsIn(ids: readonly string[], nights: readonly string[]): 'blocked' | 'booked' | 'held' {
    const booked = this.db.prepare('SELECT 1 FROM booked_nights WHERE listing_id = ? AND night = ?');
    const insert = this.db.prepare('INSERT OR IGNORE INTO blocked_nights (listing_id, night) VALUES (?, ?)');
    return transaction(this.db, () => {
      settleBookings(this.db, this.paymentTtlSeconds);
      if (ids.some(id => nights.some(night => booked.get(id, night) !== undefined))) {
        return 'booked';
      }
      if (ids.some(id => nights.some(night => isNightHeld(this.db, id, night)))) {
        return 'held';
      }
      for (const id of ids) {
        for (const night of nights) {
          insert.run(id, night);
        }
      }
      return 'blocked';
    });
  }

  /** Blocks each of `nights` in the listing `id`: see `blockNightsIn`. */
  blockNights(id: string, nights: readonly string[]): 'blocked' | 'booked' | 'held' {
    return this.blockNightsIn([id], nights);
  }

  /** Frees the blocked nights from `from` up to the night before `to`. A night not blocked is left as it is. */
  unblockNights(id: string, from: string, to: string): void {
    this.db.prepare('DELETE FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?').run(id, from, to);
  }

  /**
   * Sets the nightly price of each of `nights`, in cents, in each of the listings `ids`, replacing the price a night had
   * from an earlier season.
   */
  setSeasonalPricesIn(ids: readonly string[], nights: readonly string[], nightlyPrice: number): void {
    const upsert = this.db.prepare(
      `INSERT INTO seasonal_prices (listing_id, night, nightly_price) VALUES (?, ?, ?)
       ON CONFLICT (listing_id, night) DO UPDATE SET nightly_price = excluded.nightly_price`,
    );
    transaction(this.db, () => {
      for (const id of ids) {
        for (const night of nights) {
          upsert.run(id, night, nightlyPrice);
        }
      }
    });
  }

  /** Sets the nightly price of each of `nights`, in cents, in the listing `id`: see `setSeasonalPricesIn`. */
  setSeasonalPrices(id: string, nights: readonly string[], nightlyPrice: number): void {
    this.setSeasonalPricesIn([id], nights, nightlyPrice);
  }

  /** Clears the seasons of the nights from `from` up to the night before `to`: those nights cost the nightly price again. */
  clearSeasonalPrices(id: string, from: string, to: string): void {
    this.db.prepare('DELETE FROM seasonal_prices WHERE listing_id = ? AND night >= ? AND night < ?').run(id, from, to);
  }

  /** The nightly price of each night from `from` up to the night before `to` that a season covers, by night. */
  seasonalPricesOf(id: string, from: string, to: string): Map<string, number> {
    const rows = this.db
      .prepare(
        'SELECT night, nightly_price FROM seasonal_prices WHERE listing_id = ? AND night >= ? AND night < ? ORDER BY night',
      )
      .all(id, from, to) as unknown as { night: string; nightly_price: number }[];
    return new Map(rows.map(row => [row.night, row.nightly_price]));
  }

  /**
   * For the nights from `from` up to the night before `to`: how many are blocked, and how many of the others a confirmed
   * booking takes. A requested stay takes its nights too, but it is not counted: only a confirmed one is booked. A night
   * both blocked and booked is counted as blocked only.
   */
  nightCountsOf(id: string, from: string, to: string): { blocked: number; booked: number } {
    const { blocked } = this.db
      .prepare('SELECT COUNT(*) AS blocked FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?')
      .get(id, from, to) as unknown as { blocked: number };
    const { booked } = this.db
      .prepare(
        `SELECT COUNT(*) AS booked FROM booked_nights
         JOIN bookings ON bookings.id = booked_nights.booking_id
         WHERE booked_nights.listing_id = ? AND bookings.status = 'confirmed'
           AND booked_nights.night >= ? AND booked_nights.night < ?
           AND NOT EXISTS (SELECT 1 FROM blocked_nights
             WHERE blocked_nights.listing_id = booked_nights.listing_id AND blocked_nights.night = booked_nights.night)`,
      )
      .get(id, from, to) as unknown as { booked: number };
    return { blocked, booked };
  }

  /**
   * The nights from `from` up to the night before `to` that cannot be booked: blocked by the host, booked by a traveller,
   * or held by a traveller. The holds of `viewerId` do not count: a hold does not take nights for the traveller who holds
   * them. Without a `viewerId`, every running hold counts.
   */
  unavailableNights(id: string, from: string, to: string, viewerId?: string): Set<string> {
    settleBookings(this.db, this.paymentTtlSeconds);
    const rows = this.db
      .prepare(
        `SELECT night FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?
         UNION
         SELECT night FROM booked_nights WHERE listing_id = ? AND night >= ? AND night < ?`,
      )
      .all(id, from, to, id, from, to) as unknown as { night: string }[];
    const unavailable = new Set(rows.map(row => row.night));
    for (const night of heldNightsOf(this.db, id, from, to, viewerId)) {
      unavailable.add(night);
    }
    return unavailable;
  }

  /**
   * The published listings with room for `guests`, in the city (whatever its case) when the search gives one, and in the
   * area when it gives one, in the order a search gives them:
   * the lowest nightly price first, then the one published first, then by id. With a `stay`, a listing is left out
   * when one of the stay's nights is blocked, booked or held, when the stay is shorter or longer than the listing's stay
   * limits, when the check-in is less notice or further ahead than the listing's booking window allows, counted from
   * today, or when the check-in or the check-out falls on a day of the week the listing does not allow for it. A night of
   * a request that has expired is free. The filters leave out more: a listing whose nightly price is
   * above `maxPrice`, one that lacks any of the `amenities`, and, when `pets` is asked, one that does not allow pets.
   */
  searchPublished(search: ListingSearch): Listing[] {
    settleBookings(this.db, this.paymentTtlSeconds);
    expireHolds(this.db);
    const { city, area, guests, stay, maxPrice, amenities, pets } = search;
    const today = todayUtc();
    const conditions = ["status = 'published'", 'capacity >= ?'];
    const values: (string | number)[] = [guests];
    if (city !== undefined) {
      conditions.push('fold_case(city) = fold_case(?)');
      values.push(city);
    }
    if (area !== undefined) {
      // A listing with no location has null coordinates, which no comparison holds for: an area never finds it.
      conditions.push('latitude BETWEEN ? AND ?', 'longitude BETWEEN ? AND ?');
      values.push(area.south, area.north, area.west, area.east);
    }
    if (stay !== undefined) {
      conditions.push(
        'min_nights <= ?',
        'max_nights >= ?',
        `NOT EXISTS (SELECT 1 FROM blocked_nights
           WHERE blocked_nights.listing_id = listings.id AND blocked_nights.night >= ? AND blocked_nights.night < ?)`,
        `NOT EXISTS (SELECT 1 FROM booked_nights
           WHERE booked_nights.listing_id = listings.id AND booked_nights.night >= ? AND booked_nights.night < ?)`,
        `NOT EXISTS (SELECT 1 FROM holds
           WHERE holds.listing_id = listings.id AND holds.check_in < ? AND holds.check_out > ?)`,
        // The check-in is no earlier than today plus the notice, and no later than today plus the most days ahead.
        "date(?, '+' || min_notice_days || ' days') <= ?",
        "? <= date(?, '+' || max_advance_days || ' days')",
        // The days of the week are those of the dates, in UTC: a listing lists the days its stays may start and end on.
        'EXISTS (SELECT 1 FROM json_each(listings.check_in_days) WHERE json_each.value = ?)',
        'EXISTS (SELECT 1 FROM json_each(listings.check_out_days) WHERE json_each.value = ?)',
      );
      values.push(
        stay.nights,
        stay.nights,
        stay.checkIn,
        stay.checkOut,
        stay.checkIn,
        stay.checkOut,
        stay.checkOut,
        stay.checkIn,
        today,
        stay.checkIn,
        stay.checkIn,
        today,
        dayOfWeekOf(stay.checkIn),
        dayOfWeekOf(stay.checkOut),
      );
    }
    if (maxPrice !== undefined) {
      conditions.push('nightly_price <= ?');
      values.push(maxPrice);
    }
    for (const amenity of amenities) {
      conditions.push('EXISTS (SELECT 1 FROM json_each(listings.amenities) WHERE json_each.value = ?)');
      values.push(amenity);
    }
    if (pets) {
      conditions.push("json_extract(listings.house_rules, '$.pets') = 1");
    }
    const rows = this.db
      .prepare(
        `SELECT * FROM listings
         WHERE ${conditions.join(' AND ')}
         ORDER BY nightly_price ASC, COALESCE(published_at, created_at) ASC, id ASC`,
      )
      .all(...values) as unknown as ListingRow[];
    return rows.map(toListing);
  }

  /** The host's listings in every status, the most recently created first. */
  listByHost(hostId: string): Listing[] {
    const rows = this.db
      .prepare('SELECT * FROM listings WHERE host_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(hostId) as unknown as ListingRow[];
    return rows.map(toListing);
  }

  /**
   * The listings an account hosts, and those of the organisations it is a member of, in every status, the most recently
   * created first.
   */
  listForAccount(accountId: string): Listing[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM listings WHERE host_id = ? OR organisation_id IN (
           SELECT organisation_id FROM organisation_members WHERE account_id = ?
         ) ORDER BY created_at DESC, rowid DESC`,
      )
      .all(accountId, accountId) as unknown as ListingRow[];
    return rows.map(toListing);
  }
}
