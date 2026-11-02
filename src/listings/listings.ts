import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Account } from '../accounts/accounts';
import { accessToListing } from '../organisations/access';
import { inWriteTransaction } from '../database';
import { dayOf, todayAsDay } from '../dates';
import { queryValue, requireNumber, requireObject, requireString } from '../fields';
import { releaseExpiredRequests } from '../bookings/expiry';
import { releaseLapsedBookings } from '../bookings/lapse';
import { releaseExpiredHolds } from '../holds/expiry';
import { HttpError } from '../http';
import { CalendarNight, NightRange, nightsOf, parseCalendarRange, parseNightRange, parseStayLimits } from './calendar';
import { AMENITIES, Amenity, parseAmenities } from './amenities';
import { parseSeason, PriceNight } from './seasonal-prices';
import { HouseRules, houseRulesOf, parseHouseRules } from './house-rules';
import { Discounts, parseDiscounts } from './discounts';
import { Area, Location, parseArea, parseLocation } from './location';
import { BookingWindow, parseBookingWindow } from './booking-window';
import { ArrivalDays, arrivalDaysOf, parseArrivalDays, weekdayOf } from './arrival-days';
import { parseListingIds } from './bulk';

export const CANCELLATION_POLICIES = ['flexible', 'moderate', 'strict'] as const;
export type CancellationPolicy = (typeof CANCELLATION_POLICIES)[number];

/** `instant` books a stay at once; `request` makes a request the host accepts or declines. */
export const BOOKING_MODES = ['instant', 'request'] as const;
export type BookingMode = (typeof BOOKING_MODES)[number];

export const LISTING_STATUSES = ['draft', 'published', 'suspended', 'archived'] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

const MAX_TITLE_LENGTH = 100;
const MAX_CAPACITY = 16;
const MIN_NIGHTLY_PRICE = 100;

/** A listing as the API answers it. Prices are whole cents. */
export interface Listing {
  id: string;
  hostId: string;
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: CancellationPolicy;
  status: ListingStatus;
  /** The shortest and the longest stay the listing takes, in nights. */
  minNights: number;
  maxNights: number;
  /** The city's tourist tax per guest and per night, in cents. 0 until the host declares one. */
  touristTax: number;
  /** How a stay is booked: at once, or on the host's answer. `instant` until the host says otherwise. */
  bookingMode: BookingMode;
  /** What the listing offers, in the order of `AMENITIES`. None until the host declares them. */
  amenities: Amenity[];
  /** What the listing allows and its check-in and check-out times. Undeclared until the host declares them. */
  houseRules: HouseRules;
  /** Where the listing is, in degrees. `null` until the host places it. */
  location: Location | null;
  /** The weekly and the monthly discount for a longer stay, each a percentage from 0 to 50. Both 0 until set. */
  discounts: Discounts;
  /** How much notice a stay needs and how far ahead it may start, in days. See `BookingWindow`. */
  bookingWindow: BookingWindow;
  /** The days of the week a stay may start on and end on. Every day, both ways, until the host sets them. */
  arrivalDays: ArrivalDays;
  /** The organisation the listing belongs to, or `null` when it belongs to none. See `Organisations`. */
  organisationId: string | null;
}

/**
 * The booking mode a host sets: `mode` in the body, one of `BOOKING_MODES`. A missing or mistyped field is `400`;
 * a mode not allowed is `422`.
 */
export function parseBookingMode(body: unknown): BookingMode {
  const mode = requireString(requireObject(body), 'mode');
  if (!(BOOKING_MODES as readonly string[]).includes(mode)) {
    throw new HttpError(422, `mode must be one of ${BOOKING_MODES.join(', ')}`);
  }
  return mode as BookingMode;
}

/**
 * The tourist tax a host declares: `perGuestPerNight` in the body, a whole number of cents, 0 or more.
 * A missing or mistyped field is `400`; a value not allowed is `422`.
 */
export function parseTouristTax(body: unknown): number {
  const fields = requireObject(body);
  const perGuestPerNight = requireNumber(fields, 'perGuestPerNight');
  if (!Number.isInteger(perGuestPerNight) || perGuestPerNight < 0) {
    throw new HttpError(422, 'perGuestPerNight must be a whole number of cents, 0 or more');
  }
  return perGuestPerNight;
}

/** What a host says about a listing: every field a host may replace. */
export interface ListingDescription {
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: CancellationPolicy;
}

/**
 * Checks a listing's description. A missing or mistyped field is `400`; a value not allowed is `422`.
 * The title and city are kept without their surrounding spaces.
 */
export function parseDescription(body: unknown): ListingDescription {
  const fields = requireObject(body);
  const title = requireString(fields, 'title');
  const city = requireString(fields, 'city');
  const capacity = requireNumber(fields, 'capacity');
  const nightlyPrice = requireNumber(fields, 'nightlyPrice');
  const cleaningFee = requireNumber(fields, 'cleaningFee');
  const cancellationPolicy = requireString(fields, 'cancellationPolicy');

  const trimmedTitle = title.trim();
  const titleLength = [...trimmedTitle].length;
  if (titleLength < 1 || titleLength > MAX_TITLE_LENGTH) {
    throw new HttpError(422, `title must have 1 to ${MAX_TITLE_LENGTH} characters, not only spaces`);
  }
  const trimmedCity = city.trim();
  if (trimmedCity === '') {
    throw new HttpError(422, 'city must not be blank');
  }
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > MAX_CAPACITY) {
    throw new HttpError(422, `capacity must be a whole number from 1 to ${MAX_CAPACITY}`);
  }
  if (!Number.isInteger(nightlyPrice) || nightlyPrice < MIN_NIGHTLY_PRICE) {
    throw new HttpError(422, `nightlyPrice must be a whole number of cents, at least ${MIN_NIGHTLY_PRICE}`);
  }
  if (!Number.isInteger(cleaningFee) || cleaningFee < 0) {
    throw new HttpError(422, 'cleaningFee must be a whole number of cents, 0 or more');
  }
  if (!(CANCELLATION_POLICIES as readonly string[]).includes(cancellationPolicy)) {
    throw new HttpError(422, `cancellationPolicy must be one of ${CANCELLATION_POLICIES.join(', ')}`);
  }
  return {
    title: trimmedTitle,
    city: trimmedCity,
    capacity,
    nightlyPrice,
    cleaningFee,
    cancellationPolicy: cancellationPolicy as CancellationPolicy,
  };
}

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
  amenities_json: string;
  house_rules_json: string;
  latitude: number | null;
  longitude: number | null;
  weekly_percent: number;
  monthly_percent: number;
  min_notice_days: number;
  max_advance_days: number;
  check_in_days_json: string;
  check_out_days_json: string;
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
    amenities: JSON.parse(row.amenities_json) as Amenity[],
    houseRules: houseRulesOf(row.house_rules_json),
    location:
      row.latitude === null || row.longitude === null ? null : { latitude: row.latitude, longitude: row.longitude },
    discounts: { weeklyPercent: row.weekly_percent, monthlyPercent: row.monthly_percent },
    bookingWindow: { minNoticeDays: row.min_notice_days, maxAdvanceDays: row.max_advance_days },
    arrivalDays: arrivalDaysOf(row.check_in_days_json, row.check_out_days_json),
    organisationId: row.organisation_id,
  };
}

/** What a traveller searches for: a city, the stay when one is given, the number of guests, and the filters. */
export interface Search {
  /** The city searched for. Absent when only an area is searched. */
  city?: string;
  /** The box searched for: only listings placed inside it are found. Absent when only a city is searched. */
  area?: Area;
  /** The stay searched for: the nights from its `from` (check-in) up to its `to` (check-out). */
  stay?: NightRange;
  guests: number;
  /** The highest nightly price, in cents, a listing may have. Absent: no limit. */
  maxPrice?: number;
  /** The amenities a listing must have, every one of them, in the order of `AMENITIES`. Empty: none is required. */
  amenities: Amenity[];
  /** Whether only the listings that allow pets are found. */
  pets: boolean;
}

/** A query-string date that must be a real date. Anything else is `400`, named after its parameter. */
function searchDay(value: string, name: string): number {
  const day = dayOf(value);
  if (day === undefined) {
    throw new HttpError(400, `${name} must be a date as YYYY-MM-DD`);
  }
  return day;
}

/** The highest nightly price, a whole number of cents from 0 up. Anything else is `400`. */
function searchMaxPrice(value: string): number {
  if (!/^\d+$/.test(value)) {
    throw new HttpError(400, 'maxPrice must be a whole number of cents, 0 or more');
  }
  return Number(value);
}

/** The amenities a search asks for: names from `AMENITIES` separated by commas. Any other name is `400`. */
function searchAmenities(value: string): Amenity[] {
  const named = new Set<string>();
  for (const item of value.split(',')) {
    if (!(AMENITIES as readonly string[]).includes(item)) {
      throw new HttpError(400, `amenities must be among ${AMENITIES.join(', ')}, separated by commas; ${item} is not`);
    }
    named.add(item);
  }
  return AMENITIES.filter(amenity => named.has(amenity));
}

/** Whether to find only the listings that allow pets: `true`, or `false` (or absent) to filter nothing. */
function searchPets(value: string | undefined): boolean {
  if (value === undefined || value === 'false') {
    return false;
  }
  if (value === 'true') {
    return true;
  }
  throw new HttpError(400, 'pets must be true or false');
}

/**
 * Checks a search. A search that makes no sense is `400`: no city and no area, a city that is blank, a check-in without
 * a check-out or the reverse, a check-out on or before the check-in, fewer than one guest, a highest price below 0 or
 * not in whole cents, an amenity outside `AMENITIES`, a pets flag that is neither true nor false, or an area that is
 * not one (see `parseArea`). Guests default to 1.
 */
export function parseSearch(query: Record<string, unknown>): Search {
  const city = queryValue(query, 'city');
  const area = parseArea(query);
  if (city === undefined && area === undefined) {
    throw new HttpError(400, 'city or an area is required');
  }
  if (city !== undefined && city.trim() === '') {
    throw new HttpError(400, 'city must not be blank');
  }

  const checkIn = queryValue(query, 'checkIn');
  const checkOut = queryValue(query, 'checkOut');
  if ((checkIn === undefined) !== (checkOut === undefined)) {
    throw new HttpError(400, 'checkIn and checkOut must be given together');
  }
  let stay: NightRange | undefined;
  if (checkIn !== undefined && checkOut !== undefined) {
    const nights = searchDay(checkOut, 'checkOut') - searchDay(checkIn, 'checkIn');
    if (nights < 1) {
      throw new HttpError(400, 'checkOut must be after checkIn: a stay is at least one night');
    }
    stay = { from: checkIn, to: checkOut, nights };
  }

  const guests = queryValue(query, 'guests');
  if (guests !== undefined && (!/^\d+$/.test(guests) || Number(guests) < 1)) {
    throw new HttpError(400, 'guests must be a whole number, 1 or more');
  }

  const maxPrice = queryValue(query, 'maxPrice');
  const amenities = queryValue(query, 'amenities');
  const pets = queryValue(query, 'pets');

  return {
    city: city?.trim(),
    area,
    stay,
    guests: guests === undefined ? 1 : Number(guests),
    maxPrice: maxPrice === undefined ? undefined : searchMaxPrice(maxPrice),
    amenities: amenities === undefined ? [] : searchAmenities(amenities),
    pets: searchPets(pets),
  };
}

/** Cities are compared without their case, and without the spaces around them. */
function cityKey(city: string): string {
  return city.trim().normalize('NFC').toLowerCase();
}

function now(): string {
  return new Date().toISOString();
}

/** Who may make a change: `host` only, or the host and the managers of its organisation. */
type ChangeBy = 'host' | 'manager';

/** The listings the application holds, and the rules for who sees and changes each one. */
export class Listings {
  constructor(private readonly database: DatabaseSync) {}

  /** Creates a draft listing for a host and returns its id. Only a host may create one: anyone else is `403`. */
  create(actor: Account, body: unknown): string {
    if (!actor.roles.includes('host')) {
      throw new HttpError(403, 'only a host can create a listing');
    }
    const description = parseDescription(body);
    const id = randomUUID();
    this.database
      .prepare(
        `INSERT INTO listings
           (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)`,
      )
      .run(
        id,
        actor.id,
        description.title,
        description.city,
        description.capacity,
        description.nightlyPrice,
        description.cleaningFee,
        description.cancellationPolicy,
        now(),
      );
    return id;
  }

  /**
   * The listing as `viewer` may see it as a traveller, or `undefined` when it does not exist to them. Anyone sees a
   * published listing; a listing in any other state is seen by its host only. Travellers, members included, book
   * through this, so a member gains nothing over a traveller here.
   */
  findVisible(id: string, viewer: Account | undefined): Listing | undefined {
    const listing = this.find(id);
    if (listing === undefined) {
      return undefined;
    }
    if (listing.status === 'published' || listing.hostId === viewer?.id) {
      return listing;
    }
    return undefined;
  }

  /**
   * The listing as `viewer` may read it: as `findVisible` shows it, and also in any state to the members of its
   * organisation, managers and viewers alike. Anyone else gets what `findVisible` gives.
   */
  findReadable(id: string, viewer: Account | undefined): Listing | undefined {
    const listing = this.findVisible(id, viewer);
    if (listing !== undefined || viewer === undefined) {
      return listing;
    }
    return accessToListing(this.database, id, viewer.id) === undefined ? undefined : this.find(id);
  }

  /** Replaces every field of the description. Only its host or a manager may, and not once it is archived. */
  replace(actor: Account, id: string, body: unknown): Listing {
    const listing = this.forChange(id, actor);
    const description = parseDescription(body);
    if (listing.status === 'archived') {
      throw new HttpError(409, 'cannot change: the listing is archived');
    }
    this.database
      .prepare(
        `UPDATE listings
            SET title = ?, city = ?, capacity = ?, nightly_price = ?, cleaning_fee = ?, cancellation_policy = ?
          WHERE id = ?`,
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
    return this.find(id)!;
  }

  /** A draft or a suspended listing becomes published, and travellers can find and book it. */
  publish(actor: Account, id: string): Listing {
    return this.move(actor, id, 'publish', ['draft', 'suspended'], 'published');
  }

  /** A published listing is suspended: nobody can book it until its host publishes it again. */
  suspend(actor: Account, id: string): Listing {
    return this.move(actor, id, 'suspend', ['published'], 'suspended');
  }

  /** A listing is archived from any state, and an archived one changes no more. */
  archive(actor: Account, id: string): Listing {
    return this.move(actor, id, 'archive', ['draft', 'published', 'suspended'], 'archived');
  }

  /**
   * Blocks the nights of a range, so nobody can book them. Only its host or a manager may, and not once it is archived.
   * A night already blocked stays blocked. Answers the listing.
   */
  blockNights(actor: Account, id: string, body: unknown): Listing {
    return this.blockAcross(actor, [id], body, 'manager')[0];
  }

  /**
   * Blocks the nights of one range in every listing `listingIds` names (see `parseListingIds`): all of them, or none.
   * Each listing is checked as `blockNights` checks it, but only its host may change it here, not a manager, and one
   * that cannot take the change refuses the whole.
   * Answers the listings, in the order named.
   */
  blockNightsAcross(actor: Account, body: unknown): Listing[] {
    return this.blockAcross(actor, parseListingIds(body), body, 'host');
  }

  /** Blocks a range in each listing given, as one write: a refusal for any of them changes none. */
  private blockAcross(actor: Account, ids: string[], body: unknown, by: ChangeBy): Listing[] {
    return inWriteTransaction(this.database, () => {
      const listings = ids.map(id => this.forChange(id, actor, by));
      const range = parseNightRange(body);
      for (const listing of listings) {
        this.refuseIfArchived(listing, 'change its calendar');
      }
      for (const id of ids) {
        // A range with a booked night is refused whole: a booked night cannot be blocked.
        if (this.hasBookedNight(id, range.from, range.to)) {
          throw new HttpError(409, 'cannot block: one of the nights is booked');
        }
        // Nor can a night a traveller holds: the holder has it for now, so it is refused whole too.
        if (this.hasHeldNight(id, range.from, range.to)) {
          throw new HttpError(409, 'cannot block: one of the nights is held');
        }
      }
      // One statement per listing, so a range is blocked whole or not at all.
      const block = this.database.prepare(
        `WITH RECURSIVE nights (night) AS (
           SELECT ?
           UNION ALL
           SELECT date(night, '+1 day') FROM nights WHERE night < date(?, '-1 day')
         )
         INSERT OR IGNORE INTO blocked_nights (listing_id, night) SELECT ?, night FROM nights`,
      );
      for (const id of ids) {
        block.run(range.from, range.to, id);
      }
      return ids.map(id => this.find(id)!);
    });
  }

  /**
   * Frees the nights of a range, so they can be booked again. Only its host or a manager may, and not once it is archived.
   * A night not blocked changes nothing. Answers the listing.
   */
  unblockNights(actor: Account, id: string, body: unknown): Listing {
    const listing = this.forChange(id, actor);
    const range = parseNightRange(body);
    this.refuseIfArchived(listing, 'change its calendar');
    this.database
      .prepare('DELETE FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?')
      .run(id, range.from, range.to);
    return this.find(id)!;
  }

  /**
   * Sets a season: each night of a range costs the price given, replacing any price an earlier season set for it.
   * Only its host or a manager may, and not once it is archived. Nights already booked keep the price they were given. Answers the listing.
   */
  setSeason(actor: Account, id: string, body: unknown): Listing {
    return this.seasonAcross(actor, [id], body, 'manager')[0];
  }

  /**
   * Sets the same season in every listing `listingIds` names (see `parseListingIds`): all of them, or none. Each listing
   * is checked as `setSeason` checks it, but only its host may change it here, not a manager, and one that cannot take
   * the change refuses the whole. Answers the listings,
   * in the order named.
   */
  setSeasonsAcross(actor: Account, body: unknown): Listing[] {
    return this.seasonAcross(actor, parseListingIds(body), body, 'host');
  }

  /** Sets a season in each listing given, as one write: a refusal for any of them changes none. */
  private seasonAcross(actor: Account, ids: string[], body: unknown, by: ChangeBy): Listing[] {
    return inWriteTransaction(this.database, () => {
      const listings = ids.map(id => this.forChange(id, actor, by));
      const season = parseSeason(body);
      for (const listing of listings) {
        this.refuseIfArchived(listing, 'change its seasonal prices');
      }
      // One statement per listing, so a season is set whole or not at all.
      const set = this.database.prepare(
        `WITH RECURSIVE nights (night) AS (
           SELECT ?
           UNION ALL
           SELECT date(night, '+1 day') FROM nights WHERE night < date(?, '-1 day')
         )
         INSERT OR REPLACE INTO seasonal_prices (night, listing_id, nightly_price)
           SELECT night, ?, ? FROM nights`,
      );
      for (const id of ids) {
        set.run(season.from, season.to, id, season.nightlyPrice);
      }
      return ids.map(id => this.find(id)!);
    });
  }

  /**
   * Clears the nights of a range: each goes back to the listing's nightly price. Only its host or a manager may, and not once it is
   * archived. A night with no season changes nothing. Answers the listing.
   */
  clearSeasons(actor: Account, id: string, body: unknown): Listing {
    const listing = this.forChange(id, actor);
    const range = parseNightRange(body);
    this.refuseIfArchived(listing, 'change its seasonal prices');
    this.database
      .prepare('DELETE FROM seasonal_prices WHERE listing_id = ? AND night >= ? AND night < ?')
      .run(id, range.from, range.to);
    return this.find(id)!;
  }

  /** Sets the shortest and the longest stay the listing takes. Only its host or a manager may, and not once it is archived. */
  setStayLimits(actor: Account, id: string, body: unknown): Listing {
    const listing = this.forChange(id, actor);
    const limits = parseStayLimits(body);
    this.refuseIfArchived(listing, 'change its stay limits');
    this.database
      .prepare('UPDATE listings SET min_nights = ?, max_nights = ? WHERE id = ?')
      .run(limits.minNights, limits.maxNights, id);
    return this.find(id)!;
  }

  /**
   * Sets how the listing is booked. Only its host or a manager may, and not once it is archived. A request already made stays
   * a request whatever the mode becomes. Answers the listing.
   */
  setBookingMode(actor: Account, id: string, body: unknown): Listing {
    const listing = this.forChange(id, actor);
    const mode = parseBookingMode(body);
    this.refuseIfArchived(listing, 'change its booking mode');
    this.database.prepare('UPDATE listings SET booking_mode = ? WHERE id = ?').run(mode, id);
    return this.find(id)!;
  }

  /**
   * Replaces the amenities the listing offers with the ones given: the whole set, so an empty list clears it. Only its
   * host may, and not once it is archived. Answers the listing.
   */
  setAmenities(actor: Account, id: string, body: unknown): Listing {
    const listing = this.forChange(id, actor);
    const amenities = parseAmenities(body);
    this.refuseIfArchived(listing, 'change its amenities');
    this.database.prepare('UPDATE listings SET amenities_json = ? WHERE id = ?').run(JSON.stringify(amenities), id);
    return this.find(id)!;
  }

  /**
   * Replaces the house rules of the listing: pets, smoking and events, and the times guests arrive and leave. Only its
   * host may, and not once it is archived. Answers the listing.
   */
  setHouseRules(actor: Account, id: string, body: unknown): Listing {
    const listing = this.forChange(id, actor);
    const rules = parseHouseRules(body);
    this.refuseIfArchived(listing, 'change its house rules');
    this.database.prepare('UPDATE listings SET house_rules_json = ? WHERE id = ?').run(JSON.stringify(rules), id);
    return this.find(id)!;
  }

  /**
   * Places the listing: its latitude and longitude, in degrees, replace any earlier place. Only its host or a manager may, and not
   * once it is archived. Answers the listing.
   */
  setLocation(actor: Account, id: string, body: unknown): Listing {
    const listing = this.forChange(id, actor);
    const location = parseLocation(body);
    this.refuseIfArchived(listing, 'change its location');
    this.database
      .prepare('UPDATE listings SET latitude = ?, longitude = ? WHERE id = ?')
      .run(location.latitude, location.longitude, id);
    return this.find(id)!;
  }

  /** Sets the tourist tax per guest and per night. Only its host or a manager may, and not once it is archived. */
  setTouristTax(actor: Account, id: string, body: unknown): Listing {
    const listing = this.forChange(id, actor);
    const perGuestPerNight = parseTouristTax(body);
    this.refuseIfArchived(listing, 'change its tourist tax');
    this.database.prepare('UPDATE listings SET tourist_tax = ? WHERE id = ?').run(perGuestPerNight, id);
    return this.find(id)!;
  }

  /**
   * Sets the weekly and the monthly discount together: both replaced, so a 0 switches one off. Only its host or a manager may, and
   * not once it is archived. A quote given before keeps the discount it was given. Answers the listing.
   */
  setDiscounts(actor: Account, id: string, body: unknown): Listing {
    const listing = this.forChange(id, actor);
    const discounts = parseDiscounts(body);
    this.refuseIfArchived(listing, 'change its discounts');
    this.database
      .prepare('UPDATE listings SET weekly_percent = ?, monthly_percent = ? WHERE id = ?')
      .run(discounts.weeklyPercent, discounts.monthlyPercent, id);
    return this.find(id)!;
  }

  /**
   * Sets how much notice a stay needs and how far ahead it may start. Only its host or a manager may, and not once it is archived.
   * A stay already quoted or booked keeps what it was given. Answers the listing.
   */
  setBookingWindow(actor: Account, id: string, body: unknown): Listing {
    const listing = this.forChange(id, actor);
    const window = parseBookingWindow(body);
    this.refuseIfArchived(listing, 'change its booking window');
    this.database
      .prepare('UPDATE listings SET min_notice_days = ?, max_advance_days = ? WHERE id = ?')
      .run(window.minNoticeDays, window.maxAdvanceDays, id);
    return this.find(id)!;
  }

  /**
   * Sets the days of the week a stay may start on and end on. Only its host or a manager may, and not once it is archived.
   * A stay already quoted or booked keeps what it was given. Answers the listing.
   */
  setArrivalDays(actor: Account, id: string, body: unknown): Listing {
    const listing = this.forChange(id, actor);
    const days = parseArrivalDays(body);
    this.refuseIfArchived(listing, 'change its arrival days');
    this.database
      .prepare('UPDATE listings SET check_in_days_json = ?, check_out_days_json = ? WHERE id = ?')
      .run(JSON.stringify(days.checkInDays), JSON.stringify(days.checkOutDays), id);
    return this.find(id)!;
  }

  /** Whether any night from `from` up to `to` (not itself a night) is blocked for the listing. */
  hasBlockedNight(id: string, from: string, to: string): boolean {
    return (
      this.database
        .prepare('SELECT 1 FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ? LIMIT 1')
        .get(id, from, to) !== undefined
    );
  }

  /**
   * Whether any night from `from` up to `to` (not itself a night) is held by a booking, a waiting request included.
   * The nights of requests that have lapsed are released first, so they are not counted. The nights held by the booking
   * `exceptBookingId`, when given, are not counted either: a change of that booking's dates keeps its own nights.
   */
  hasBookedNight(id: string, from: string, to: string, exceptBookingId?: string): boolean {
    releaseExpiredRequests(this.database);
    releaseLapsedBookings(this.database);
    return (
      this.database
        .prepare(
          `SELECT 1 FROM booked_nights WHERE listing_id = ? AND night >= ? AND night < ? AND booking_id IS NOT ?
           LIMIT 1`,
        )
        .get(id, from, to, exceptBookingId ?? null) !== undefined
    );
  }

  /**
   * Whether any night from `from` up to `to` (not itself a night) is held by a hold that is running. The nights of holds
   * that have lapsed are released first. The holds of `exceptHolderId`, when given, are not counted: a traveller's own
   * holds do not take their nights from them.
   */
  hasHeldNight(id: string, from: string, to: string, exceptHolderId?: string): boolean {
    releaseExpiredHolds(this.database);
    return (
      this.database
        .prepare(
          `SELECT 1 FROM held_nights AS held
             JOIN holds ON holds.id = held.hold_id
            WHERE held.listing_id = ? AND held.night >= ? AND held.night < ? AND holds.account_id IS NOT ?
            LIMIT 1`,
        )
        .get(id, from, to, exceptHolderId ?? null) !== undefined
    );
  }

  /**
   * Whether any night from `from` up to `to` cannot be booked: it is blocked by the host, booked, or held. A booking
   * and a change of dates may be given the booking whose nights they keep (`exceptBookingId`), and the traveller whose
   * holds do not take their nights (`exceptHolderId`); see `hasBookedNight` and `hasHeldNight`.
   */
  hasUnavailableNight(
    id: string,
    from: string,
    to: string,
    except: { exceptBookingId?: string; exceptHolderId?: string } = {},
  ): boolean {
    return (
      this.hasBlockedNight(id, from, to) ||
      this.hasBookedNight(id, from, to, except.exceptBookingId) ||
      this.hasHeldNight(id, from, to, except.exceptHolderId)
    );
  }

  /**
   * The calendar of a listing for a range of nights: each night, in date order, and whether it can be booked.
   * Anyone who can see the listing reads it; a listing they cannot see is `404`.
   */
  calendar(id: string, viewer: Account | undefined, query: Record<string, unknown>): CalendarNight[] {
    if (this.findReadable(id, viewer) === undefined) {
      throw new HttpError(404, 'no such listing');
    }
    const range = parseCalendarRange(query);
    releaseExpiredRequests(this.database);
    releaseLapsedBookings(this.database);
    releaseExpiredHolds(this.database);
    const unavailable = new Set(
      (
        this.database
          .prepare(
            `SELECT night FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?
             UNION
             SELECT night FROM booked_nights WHERE listing_id = ? AND night >= ? AND night < ?
             UNION
             SELECT night FROM held_nights WHERE listing_id = ? AND night >= ? AND night < ?`,
          )
          .all(id, range.from, range.to, id, range.from, range.to, id, range.from, range.to) as { night: string }[]
      ).map(row => row.night),
    );
    return nightsOf(range).map(date => ({ date, available: !unavailable.has(date) }));
  }

  /**
   * The price of each night of a range, in date order: the season's price where a season prices the night, else the
   * listing's nightly price. A stay is priced by these, night by night.
   */
  nightlyPricesOf(listing: Listing, range: NightRange): PriceNight[] {
    const seasons = new Map(
      (
        this.database
          .prepare('SELECT night, nightly_price FROM seasonal_prices WHERE listing_id = ? AND night >= ? AND night < ?')
          .all(listing.id, range.from, range.to) as { night: string; nightly_price: number }[]
      ).map(row => [row.night, row.nightly_price]),
    );
    return nightsOf(range).map(date => ({ date, nightlyPrice: seasons.get(date) ?? listing.nightlyPrice }));
  }

  /**
   * The price of each night of a range the listing is read for, in date order. Anyone who can see the listing reads
   * it; a listing they cannot see is `404`.
   */
  prices(id: string, viewer: Account | undefined, query: Record<string, unknown>): PriceNight[] {
    const listing = this.findReadable(id, viewer);
    if (listing === undefined) {
      throw new HttpError(404, 'no such listing');
    }
    return this.nightlyPricesOf(listing, parseCalendarRange(query));
  }

  /**
   * The published listings in the searched city (or, with an area, inside the box) that take the guests, in the order
   * the product states:
   * the lowest nightly price first, then the listing published first, then by id. Anyone may search.
   * With a stay, a listing is left out when a night of the stay is blocked or booked, when the stay is shorter or longer
   * than the listing takes, when the stay starts with less notice or further ahead than the listing's booking window,
   * or when the stay starts or ends on a day the listing does not allow. The filters only leave listings out: a highest
   * price, every amenity asked for, and pets when they are asked for. The order is the same whatever the filters.
   */
  search(search: Search): Listing[] {
    const wanted = search.city === undefined ? undefined : cityKey(search.city);
    releaseExpiredRequests(this.database);
    releaseLapsedBookings(this.database);
    releaseExpiredHolds(this.database);
    const conditions = ["status = 'published'", 'capacity >= ?'];
    const values: (string | number)[] = [search.guests];
    if (search.area !== undefined) {
      // A listing with no location has null coordinates, which no range holds: it is never found by an area.
      const { south, west, north, east } = search.area;
      conditions.push('latitude BETWEEN ? AND ?', 'longitude BETWEEN ? AND ?');
      values.push(south, north, west, east);
    }
    if (search.maxPrice !== undefined) {
      conditions.push('nightly_price <= ?');
      values.push(search.maxPrice);
    }
    if (search.pets) {
      conditions.push("json_extract(house_rules_json, '$.pets') = 1");
    }
    for (const amenity of search.amenities) {
      conditions.push('EXISTS (SELECT 1 FROM json_each(listings.amenities_json) AS offered WHERE offered.value = ?)');
      values.push(amenity);
    }
    if (search.stay !== undefined) {
      const { from, to, nights } = search.stay;
      conditions.push('min_nights <= ?', 'max_nights >= ?');
      values.push(nights, nights);
      conditions.push(
        'NOT EXISTS (SELECT 1 FROM blocked_nights AS blocked WHERE blocked.listing_id = listings.id AND blocked.night >= ? AND blocked.night < ?)',
      );
      values.push(from, to);
      conditions.push(
        'NOT EXISTS (SELECT 1 FROM booked_nights AS booked WHERE booked.listing_id = listings.id AND booked.night >= ? AND booked.night < ?)',
      );
      values.push(from, to);
      conditions.push(
        'NOT EXISTS (SELECT 1 FROM held_nights AS held WHERE held.listing_id = listings.id AND held.night >= ? AND held.night < ?)',
      );
      values.push(from, to);
      // The window is counted from today to the check-in, in days, as a quote counts it.
      const daysAhead = dayOf(from)! - todayAsDay();
      conditions.push('min_notice_days <= ?', 'max_advance_days >= ?');
      values.push(daysAhead, daysAhead);
      // The days of the week the stay starts and ends on, as the listing's arrival days name them.
      conditions.push(
        'EXISTS (SELECT 1 FROM json_each(listings.check_in_days_json) AS allowed WHERE allowed.value = ?)',
        'EXISTS (SELECT 1 FROM json_each(listings.check_out_days_json) AS allowed WHERE allowed.value = ?)',
      );
      values.push(weekdayOf(dayOf(from)!), weekdayOf(dayOf(to)!));
    }
    const rows = this.database
      .prepare(
        `SELECT * FROM listings
          WHERE ${conditions.join(' AND ')}
          ORDER BY nightly_price ASC, published_at ASC, id ASC`,
      )
      .all(...values) as unknown as ListingRow[];
    return rows.filter(row => wanted === undefined || cityKey(row.city) === wanted).map(toListing);
  }

  /**
   * The listings the account hosts, and those of the organisations it is a member of, whatever their state, the most
   * recently created first. An account that hosts none and is a member of none is `403`.
   */
  listMine(actor: Account): Listing[] {
    const memberships = this.database
      .prepare('SELECT COUNT(*) AS count FROM organisation_members WHERE account_id = ?')
      .get(actor.id) as { count: number };
    if (!actor.roles.includes('host') && memberships.count === 0) {
      throw new HttpError(403, 'only a host has listings');
    }
    const rows = this.database
      .prepare(
        `SELECT * FROM listings
          WHERE host_id = ?
             OR organisation_id IN (SELECT organisation_id FROM organisation_members WHERE account_id = ?)
          ORDER BY created_at DESC, rowid DESC`,
      )
      .all(actor.id, actor.id) as unknown as ListingRow[];
    return rows.map(toListing);
  }

  private move(actor: Account, id: string, action: string, from: readonly ListingStatus[], to: ListingStatus): Listing {
    const listing = this.forChange(id, actor);
    if (!from.includes(listing.status)) {
      throw new HttpError(409, `cannot ${action}: the listing is ${listing.status}`);
    }
    // Publishing dates the listing; any other move keeps the date of its last publication.
    this.database
      .prepare('UPDATE listings SET status = ?, published_at = COALESCE(?, published_at) WHERE id = ?')
      .run(to, to === 'published' ? now() : null, id);
    return this.find(id)!;
  }

  /**
   * The listing a change is made to. A listing the caller cannot see is `404`, as if it did not exist. One they can see
   * is changed by its host, and by a manager of its organisation unless `by` is `host` (the bulk routes under
   * `/hosts/me`, which are the host's alone). Anyone else, a viewer included, is `403`.
   */
  private forChange(id: string, actor: Account, by: ChangeBy = 'manager'): Listing {
    const listing = this.findReadable(id, actor);
    if (listing === undefined) {
      throw new HttpError(404, 'no such listing');
    }
    const access = accessToListing(this.database, id, actor.id);
    if (access === 'host' || (access === 'manager' && by === 'manager')) {
      return listing;
    }
    throw new HttpError(403, 'only its host can change a listing');
  }

  /** An archived listing changes no more: `409`, saying what the caller tried to change. */
  private refuseIfArchived(listing: Listing, change: string): void {
    if (listing.status === 'archived') {
      throw new HttpError(409, `cannot ${change}: the listing is archived`);
    }
  }

  /** The listing as it is kept, whatever its state, or `undefined` when there is no such listing. */
  find(id: string): Listing | undefined {
    const row = this.database.prepare('SELECT * FROM listings WHERE id = ?').get(id) as unknown as
      ListingRow | undefined;
    return row === undefined ? undefined : toListing(row);
  }
}
