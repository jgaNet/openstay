import { randomUUID } from 'node:crypto';
import { settleBookings } from '../bookings/lapse';
import type { Database } from '../database';
import { expireHolds, heldNightsOf, isNightHeld } from '../holds/hold-store';
import type { StayLimits } from './calendar';
import { todayUtc } from './dates';
import { type ArrivalDays, type DayOfWeek, dayOfWeekOf } from './arrival-days';
import type { BookingWindow } from './booking-window';
import type { Discounts } from './discounts';
import type { ExtraGuests } from './extra-guests';
import type { LastMinute } from './last-minute';
import { Amenity, AMENITIES } from './amenities';
import type { Location } from './location';
import { HouseRules } from './house-rules';
import { BookingMode, CancellationPolicy, Listing, ListingDescription, ListingStatus } from './listing';
import type { ListingSearch } from './listing-search';
import type { NightPrice } from './seasonal-prices';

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
  extra_guests_from: number | null;
  extra_guest_fee: number | null;
  last_minute_within_days: number | null;
  last_minute_percent: number | null;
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
    extraGuests:
      row.extra_guests_from === null || row.extra_guest_fee === null
        ? null
        : { fromGuests: row.extra_guests_from, perGuestPerNight: row.extra_guest_fee },
    lastMinute:
      row.last_minute_within_days === null || row.last_minute_percent === null
        ? null
        : { withinDays: row.last_minute_within_days, percent: row.last_minute_percent },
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
    private readonly db: Database,
    private readonly paymentTtlSeconds: number,
  ) {}

  /**
   * Runs `work` in one write transaction, so that what it checks about the listings and their nights is still true when it
   * writes. Nothing it writes is kept if it throws.
   */
  transaction<T>(work: () => Promise<T>): Promise<T> {
    return this.db.transaction(work);
  }

  async create(hostId: string, description: ListingDescription): Promise<string> {
    const id = randomUUID();
    await this.db.run(
      `INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'draft', $9)`,
      [
        id,
        hostId,
        description.title,
        description.city,
        description.capacity,
        description.nightlyPrice,
        description.cleaningFee,
        description.cancellationPolicy,
        new Date().toISOString(),
      ],
    );
    return id;
  }

  async find(id: string): Promise<Listing | undefined> {
    const row = await this.db.get<ListingRow>('SELECT * FROM listings WHERE id = $1', [id]);
    return row && toListing(row);
  }

  async replaceDescription(id: string, description: ListingDescription): Promise<void> {
    await this.db.run(
      'UPDATE listings SET title = $1, city = $2, capacity = $3, nightly_price = $4, cleaning_fee = $5, cancellation_policy = $6 WHERE id = $7',
      [
        description.title,
        description.city,
        description.capacity,
        description.nightlyPrice,
        description.cleaningFee,
        description.cancellationPolicy,
        id,
      ],
    );
  }

  /** Sets the status. The first publication is kept: a listing suspended and published again keeps its place in the search. */
  async setStatus(id: string, status: ListingStatus): Promise<void> {
    await this.db.run('UPDATE listings SET status = $1, published_at = COALESCE(published_at, $2) WHERE id = $3', [
      status,
      status === 'published' ? new Date().toISOString() : null,
      id,
    ]);
  }

  /** Records the stay limits of a listing. */
  async setStayLimits(id: string, limits: StayLimits): Promise<void> {
    await this.db.run('UPDATE listings SET min_nights = $1, max_nights = $2 WHERE id = $3', [
      limits.minNights,
      limits.maxNights,
      id,
    ]);
  }

  /** Records how a stay of the listing is booked. A request already made stays a request. */
  async setBookingMode(id: string, mode: BookingMode): Promise<void> {
    await this.db.run('UPDATE listings SET booking_mode = $1 WHERE id = $2', [mode, id]);
  }

  /** Records the tourist tax per guest and per night, in cents. */
  async setTouristTax(id: string, perGuestPerNight: number): Promise<void> {
    await this.db.run('UPDATE listings SET tourist_tax = $1 WHERE id = $2', [perGuestPerNight, id]);
  }

  /** Records the long-stay discounts of a listing, both at once. */
  async setDiscounts(id: string, discounts: Discounts): Promise<void> {
    await this.db.run('UPDATE listings SET weekly_discount_percent = $1, monthly_discount_percent = $2 WHERE id = $3', [
      discounts.weeklyPercent,
      discounts.monthlyPercent,
      id,
    ]);
  }

  /** Records the extra guests of a listing, both values at once. */
  async setExtraGuests(id: string, extra: ExtraGuests): Promise<void> {
    await this.db.run('UPDATE listings SET extra_guests_from = $1, extra_guest_fee = $2 WHERE id = $3', [
      extra.fromGuests,
      extra.perGuestPerNight,
      id,
    ]);
  }

  /** Records the last-minute discount of a listing, both values at once. */
  async setLastMinute(id: string, lastMinute: LastMinute): Promise<void> {
    await this.db.run('UPDATE listings SET last_minute_within_days = $1, last_minute_percent = $2 WHERE id = $3', [
      lastMinute.withinDays,
      lastMinute.percent,
      id,
    ]);
  }

  /** Records the booking window of a listing, both values at once. */
  async setBookingWindow(id: string, window: BookingWindow): Promise<void> {
    await this.db.run('UPDATE listings SET min_notice_days = $1, max_advance_days = $2 WHERE id = $3', [
      window.minNoticeDays,
      window.maxAdvanceDays,
      id,
    ]);
  }

  /** Records the days a stay of a listing may start on and end on, both lists at once, each in the order of the week. */
  async setArrivalDays(id: string, days: ArrivalDays): Promise<void> {
    await this.db.run('UPDATE listings SET check_in_days = $1, check_out_days = $2 WHERE id = $3', [
      JSON.stringify(days.checkInDays),
      JSON.stringify(days.checkOutDays),
      id,
    ]);
  }

  /** Replaces the amenities of a listing. They are kept in the order of `AMENITIES`. */
  async setAmenities(id: string, amenities: readonly Amenity[]): Promise<void> {
    const ordered = AMENITIES.filter(amenity => amenities.includes(amenity));
    await this.db.run('UPDATE listings SET amenities = $1 WHERE id = $2', [JSON.stringify(ordered), id]);
  }

  /** Records where a listing is. It is placed again, and the place it had before is gone. */
  async setLocation(id: string, location: Location): Promise<void> {
    await this.db.run('UPDATE listings SET latitude = $1, longitude = $2 WHERE id = $3', [
      location.latitude,
      location.longitude,
      id,
    ]);
  }

  /** Replaces the house rules of a listing. */
  async setHouseRules(id: string, rules: HouseRules): Promise<void> {
    await this.db.run('UPDATE listings SET house_rules = $1 WHERE id = $2', [JSON.stringify(rules), id]);
  }

  /**
   * Blocks each of `nights` (dates written `YYYY-MM-DD`) in each of the listings `ids`. A night already blocked stays
   * blocked. If any of the listings has a night that is booked, or held by a traveller, nothing is blocked in any of them,
   * and this answers which of the two it is. Call it inside `transaction` when the listings were checked first.
   */
  blockNightsIn(ids: readonly string[], nights: readonly string[]): Promise<'blocked' | 'booked' | 'held'> {
    return this.db.transaction(async () => {
      await settleBookings(this.db, this.paymentTtlSeconds);
      for (const id of ids) {
        for (const night of nights) {
          const booked = await this.db.get('SELECT 1 FROM booked_nights WHERE listing_id = $1 AND night = $2', [
            id,
            night,
          ]);
          if (booked !== undefined) {
            return 'booked';
          }
        }
      }
      for (const id of ids) {
        for (const night of nights) {
          if (await isNightHeld(this.db, id, night)) {
            return 'held';
          }
        }
      }
      for (const id of ids) {
        for (const night of nights) {
          await this.db.run('INSERT INTO blocked_nights (listing_id, night) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
            id,
            night,
          ]);
        }
      }
      return 'blocked';
    });
  }

  /** Blocks each of `nights` in the listing `id`: see `blockNightsIn`. */
  blockNights(id: string, nights: readonly string[]): Promise<'blocked' | 'booked' | 'held'> {
    return this.blockNightsIn([id], nights);
  }

  /** Frees the blocked nights from `from` up to the night before `to`. A night not blocked is left as it is. */
  async unblockNights(id: string, from: string, to: string): Promise<void> {
    await this.db.run('DELETE FROM blocked_nights WHERE listing_id = $1 AND night >= $2 AND night < $3', [
      id,
      from,
      to,
    ]);
  }

  /**
   * Sets the nightly price of each of `nights`, in cents, in each of the listings `ids`, replacing the price a night had
   * from an earlier season.
   */
  setSeasonalPricesIn(ids: readonly string[], nights: readonly string[], nightlyPrice: number): Promise<void> {
    return this.db.transaction(async () => {
      for (const id of ids) {
        for (const night of nights) {
          await this.db.run(
            `INSERT INTO seasonal_prices (listing_id, night, nightly_price) VALUES ($1, $2, $3)
             ON CONFLICT (listing_id, night) DO UPDATE SET nightly_price = excluded.nightly_price`,
            [id, night, nightlyPrice],
          );
        }
      }
    });
  }

  /** Sets the nightly price of each of `nights`, in cents, in the listing `id`: see `setSeasonalPricesIn`. */
  setSeasonalPrices(id: string, nights: readonly string[], nightlyPrice: number): Promise<void> {
    return this.setSeasonalPricesIn([id], nights, nightlyPrice);
  }

  /**
   * Sets the nightly price of each night given in the listing `id`, each as a season of that one night, replacing what an
   * earlier season said for it. The nights not given keep their prices. Written in one transaction.
   */
  setNightPrices(id: string, prices: readonly NightPrice[]): Promise<void> {
    return this.db.transaction(async () => {
      for (const { night, nightlyPrice } of prices) {
        await this.db.run(
          `INSERT INTO seasonal_prices (listing_id, night, nightly_price) VALUES ($1, $2, $3)
           ON CONFLICT (listing_id, night) DO UPDATE SET nightly_price = excluded.nightly_price`,
          [id, night, nightlyPrice],
        );
      }
    });
  }

  /** Clears the seasons of the nights from `from` up to the night before `to`: those nights cost the nightly price again. */
  async clearSeasonalPrices(id: string, from: string, to: string): Promise<void> {
    await this.db.run('DELETE FROM seasonal_prices WHERE listing_id = $1 AND night >= $2 AND night < $3', [
      id,
      from,
      to,
    ]);
  }

  /** The nightly price of each night from `from` up to the night before `to` that a season covers, by night. */
  async seasonalPricesOf(id: string, from: string, to: string): Promise<Map<string, number>> {
    const rows = await this.db.all<{ night: string; nightly_price: number }>(
      'SELECT night, nightly_price FROM seasonal_prices WHERE listing_id = $1 AND night >= $2 AND night < $3 ORDER BY night',
      [id, from, to],
    );
    return new Map(rows.map(row => [row.night, row.nightly_price]));
  }

  /**
   * For the nights from `from` up to the night before `to`: how many are blocked, and how many of the others a confirmed
   * booking takes. A requested stay takes its nights too, but it is not counted: only a confirmed one is booked. A night
   * both blocked and booked is counted as blocked only.
   */
  async nightCountsOf(id: string, from: string, to: string): Promise<{ blocked: number; booked: number }> {
    const blocked =
      (
        await this.db.get<{ blocked: number }>(
          'SELECT COUNT(*) AS blocked FROM blocked_nights WHERE listing_id = $1 AND night >= $2 AND night < $3',
          [id, from, to],
        )
      )?.blocked ?? 0;
    const booked =
      (
        await this.db.get<{ booked: number }>(
          `SELECT COUNT(*) AS booked FROM booked_nights
         JOIN bookings ON bookings.id = booked_nights.booking_id
         WHERE booked_nights.listing_id = $1 AND bookings.status = 'confirmed'
           AND booked_nights.night >= $2 AND booked_nights.night < $3
           AND NOT EXISTS (SELECT 1 FROM blocked_nights
             WHERE blocked_nights.listing_id = booked_nights.listing_id AND blocked_nights.night = booked_nights.night)`,
          [id, from, to],
        )
      )?.booked ?? 0;
    return { blocked, booked };
  }

  /**
   * The nights from `from` up to the night before `to` that cannot be booked: blocked by the host, booked by a traveller,
   * or held by a traveller. The holds of `viewerId` do not count: a hold does not take nights for the traveller who holds
   * them. Without a `viewerId`, every running hold counts.
   */
  async unavailableNights(id: string, from: string, to: string, viewerId?: string): Promise<Set<string>> {
    await settleBookings(this.db, this.paymentTtlSeconds);
    const rows = await this.db.all<{ night: string }>(
      `SELECT night FROM blocked_nights WHERE listing_id = $1 AND night >= $2 AND night < $3
       UNION
       SELECT night FROM booked_nights WHERE listing_id = $4 AND night >= $5 AND night < $6`,
      [id, from, to, id, from, to],
    );
    const unavailable = new Set(rows.map(row => row.night));
    for (const night of await heldNightsOf(this.db, id, from, to, viewerId)) {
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
  async searchPublished(search: ListingSearch): Promise<Listing[]> {
    await settleBookings(this.db, this.paymentTtlSeconds);
    await expireHolds(this.db);
    const { city, area, guests, stay, maxPrice, amenities, pets } = search;
    const today = todayUtc();
    // Each parameter is numbered as it is added, so the numbers follow the order of the conditions.
    const values: (string | number)[] = [];
    const param = (value: string | number): string => {
      values.push(value);
      return `$${values.length}`;
    };
    const conditions = ["status = 'published'", `capacity >= ${param(guests)}`];
    if (city !== undefined) {
      conditions.push(`fold_case(city) = fold_case(${param(city)})`);
    }
    if (area !== undefined) {
      // A listing with no location has null coordinates, which no comparison holds for: an area never finds it.
      conditions.push(`latitude BETWEEN ${param(area.south)} AND ${param(area.north)}`);
      conditions.push(`longitude BETWEEN ${param(area.west)} AND ${param(area.east)}`);
    }
    if (stay !== undefined) {
      const checkIn = param(stay.checkIn);
      const checkOut = param(stay.checkOut);
      conditions.push(`min_nights <= ${param(stay.nights)}`);
      conditions.push(`max_nights >= ${param(stay.nights)}`);
      conditions.push(`NOT EXISTS (SELECT 1 FROM blocked_nights
           WHERE blocked_nights.listing_id = listings.id AND blocked_nights.night >= ${checkIn} AND blocked_nights.night < ${checkOut})`);
      conditions.push(`NOT EXISTS (SELECT 1 FROM booked_nights
           WHERE booked_nights.listing_id = listings.id AND booked_nights.night >= ${checkIn} AND booked_nights.night < ${checkOut})`);
      conditions.push(`NOT EXISTS (SELECT 1 FROM holds
           WHERE holds.listing_id = listings.id AND holds.check_in < ${checkOut} AND holds.check_out > ${checkIn})`);
      // The check-in is no earlier than today plus the notice, and no later than today plus the most days ahead.
      conditions.push(`${param(today)}::date + listings.min_notice_days <= ${checkIn}::date`);
      conditions.push(`${checkIn}::date <= ${param(today)}::date + listings.max_advance_days`);
      // The days of the week are those of the dates, in UTC: a listing lists the days its stays may start and end on.
      conditions.push(
        `EXISTS (SELECT 1 FROM json_array_elements_text(listings.check_in_days::json) AS j(value) WHERE j.value = ${param(dayOfWeekOf(stay.checkIn))})`,
      );
      conditions.push(
        `EXISTS (SELECT 1 FROM json_array_elements_text(listings.check_out_days::json) AS j(value) WHERE j.value = ${param(dayOfWeekOf(stay.checkOut))})`,
      );
    }
    if (maxPrice !== undefined) {
      conditions.push(`nightly_price <= ${param(maxPrice)}`);
    }
    for (const amenity of amenities) {
      conditions.push(
        `EXISTS (SELECT 1 FROM json_array_elements_text(listings.amenities::json) AS j(value) WHERE j.value = ${param(amenity)})`,
      );
    }
    if (pets) {
      conditions.push("(listings.house_rules::json ->> 'pets') = 'true'");
    }
    const rows = await this.db.all<ListingRow>(
      `SELECT * FROM listings
       WHERE ${conditions.join(' AND ')}
       ORDER BY nightly_price ASC, COALESCE(published_at, created_at) ASC, id ASC`,
      values,
    );
    return rows.map(toListing);
  }

  /** The host's listings in every status, the most recently created first. */
  async listByHost(hostId: string): Promise<Listing[]> {
    const rows = await this.db.all<ListingRow>(
      'SELECT * FROM listings WHERE host_id = $1 ORDER BY created_at DESC, seq DESC',
      [hostId],
    );
    return rows.map(toListing);
  }

  /**
   * The listings an account hosts, and those of the organisations it is a member of, in every status, the most recently
   * created first.
   */
  async listForAccount(accountId: string): Promise<Listing[]> {
    const rows = await this.db.all<ListingRow>(
      `SELECT * FROM listings WHERE host_id = $1 OR organisation_id IN (
         SELECT organisation_id FROM organisation_members WHERE account_id = $2
       ) ORDER BY created_at DESC, seq DESC`,
      [accountId, accountId],
    );
    return rows.map(toListing);
  }
}
