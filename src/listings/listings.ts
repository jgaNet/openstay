import { clockNow, clockIso } from '../clock';
import { randomUUID } from 'node:crypto';
import { recordDecision } from '../audit/audit';
import type { Database } from '../database';
import { expireRequests } from '../bookings/expiry';
import { daysFromToday, dayOf, nightsBetween } from '../dates';
import { expireHolds } from '../holds/expiry';
import { Refusal } from '../errors';
import { newCalendarSecret } from '../calendar-export/calendar-links';
import { inTransaction } from '../transactions';
import type { Terms } from '../terms/terms';
import { Amenity, checkAmenities } from './amenities';
import { ArrivalDays, ArrivalDaysInput, checkArrivalDays, Day, dayNameOf } from './arrival-days';
import { BookingWindow, checkBookingWindow } from './booking-window';
import { CalendarDay, checkRange, checkStayLimits, NightRange, nightsOf, StayLimits } from './calendar';
import { checkCountry, Country, DEFAULT_COUNTRY } from './countries';
import { checkCurrency, Currency, currencyOf, DEFAULT_CURRENCY } from './currencies';
import { checkHouseRules, HouseRules } from './house-rules';
import { byLanguage, checkLanguage, languageFor, MAX_DESCRIPTION_LENGTH, Text } from './languages';
import { checkLocation, Location } from './location';
import { checkNightPrices, NightPriceInput } from './night-prices';
import { checkPublishable, checkRegistrationNumber, cityRegistrationRule } from './registration';
import type { Search } from './search';

export const CANCELLATION_POLICIES = ['flexible', 'moderate', 'strict'] as const;
export type CancellationPolicy = (typeof CANCELLATION_POLICIES)[number];

export const LISTING_STATUSES = ['draft', 'published', 'suspended', 'archived'] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

/** Who suspended a listing: its host, or an administrator on a report it was upheld for (request 65). */
export const SUSPENDERS = ['host', 'moderation'] as const;
export type Suspender = (typeof SUSPENDERS)[number];

/** `instant` books a stay at once; `request` makes a request the host accepts or declines. */
export const BOOKING_MODES = ['instant', 'request'] as const;
export type BookingMode = (typeof BOOKING_MODES)[number];

/** The price of one night of a listing: its season's price, or the nightly price when no season sets one. Money is in cents. */
export interface NightPrice {
  date: string;
  nightlyPrice: number;
}

/** A season as a host sends it: a range of nights and the nightly price for each of them. */
/** The prices of a range of nights on one listing, as a bulk seasonal change answers them. */
export interface ListingPrices {
  listingId: string;
  prices: NightPrice[];
}

export interface SeasonalPriceInput extends NightRange {
  nightlyPrice: number;
}

/** What a host says about a place. Money is in cents. */
export interface Description {
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: CancellationPolicy;
}

/** A description as sent by a host, before its policy is checked against the known ones. */
export type DescriptionInput = Omit<Description, 'cancellationPolicy'> & { cancellationPolicy: string };

/** The discounts a host gives for longer stays, each a whole percentage from 0 to 50; 0 means none. */
export interface Discounts {
  weeklyPercent: number;
  monthlyPercent: number;
}

/** The fee for guests above `fromGuests` (1 to 20), per extra guest and per night, in cents. */
export interface ExtraGuests {
  fromGuests: number;
  perGuestPerNight: number;
}

/**
 * The last-minute discount: `percent` (a whole percentage from 0 to 50) off a stay whose check-in is at most
 * `withinDays` (1 to 30) days from today.
 */
export interface LastMinute {
  withinDays: number;
  percent: number;
}

const MIN_LAST_MINUTE_WITHIN_DAYS = 1;
const MAX_LAST_MINUTE_WITHIN_DAYS = 30;

export interface Listing extends Description, StayLimits {
  id: string;
  hostId: string;
  status: ListingStatus;
  /** The listing's description, in its default language: empty until written (request 85). */
  description: string;
  /** The language the listing's own title and description are in: `en` until its host makes another one the default (request 85). */
  defaultLanguage: string;
  /** Who suspended the listing while it is suspended (`host` or `moderation`); `null` in any other status. */
  suspendedBy: Suspender | null;
  /** The city's tourist tax per guest and per night, in cents. */
  touristTax: number;
  /** The discounts for a stay of a week or more, and for a stay of 28 nights or more; both 0 until declared. */
  discounts: Discounts;
  /** The fee per extra guest; `null` until the host sets it. */
  extraGuests: ExtraGuests | null;
  /** The last-minute discount; `null` until the host sets it. */
  lastMinute: LastMinute | null;
  bookingMode: BookingMode;
  /** The amenities the host declared, in the order of `AMENITIES`; none until declared. */
  amenities: Amenity[];
  houseRules: HouseRules;
  /** Where the listing is, placed by its host; `null` until it is placed. */
  location: Location | null;
  /** How much notice a stay needs and how far ahead it may start; the defaults until the host sets them. */
  bookingWindow: BookingWindow;
  /** The days of the week a stay may start on and end on; every day until the host sets them. */
  arrivalDays: ArrivalDays;
  /** The organisation the listing belongs to, or `null` when it belongs to none. */
  organisationId: string | null;
  /** The country the listing is in (request 84): `FR` until its host names another. A change of country undoes a verification. */
  country: Country;
  /** The currency the listing's amounts are in (request 87): `EUR` until its host sets another. */
  currency: Currency;
  /** Whether an administrator has verified the listing's address (request 70). A change of city, country or location undoes it. */
  verified: boolean;
  /** When the listing was verified, as an ISO 8601 time; `null` while it is not verified. */
  verifiedAt: string | null;
}

/** What a listing reads as once its address has changed, and until an administrator verifies it again. */
const NOT_VERIFIED = { verified: false, verifiedAt: null } as const;

const MAX_TITLE_LENGTH = 100;
const MIN_CAPACITY = 1;
const MAX_CAPACITY = 16;
const MIN_NIGHTLY_PRICE = 100;
const MIN_CLEANING_FEE = 0;
const MIN_TOURIST_TAX = 0;
const MIN_DISCOUNT_PERCENT = 0;
const MAX_DISCOUNT_PERCENT = 50;
/** The most listings one bulk change names. */
export const MAX_BULK_LISTINGS = 100;

/**
 * Checks the listings a bulk change names: from 1 to `MAX_BULK_LISTINGS` of them, each named once. A list that fails
 * is refused (422) before anything is read or changed.
 */
export function checkListingIds(ids: string[]): string[] {
  if (ids.length === 0 || ids.length > MAX_BULK_LISTINGS) {
    throw new Refusal(422, `a change names from 1 to ${MAX_BULK_LISTINGS} listings`);
  }
  if (new Set(ids).size !== ids.length) {
    throw new Refusal(422, 'each listing is named once');
  }
  return ids;
}

/** Checks a title: 1 to 100 characters once trimmed, not only spaces. Returns it trimmed. */
export function checkTitle(input: string): string {
  const title = input.trim();
  if (title.length === 0 || [...title].length > MAX_TITLE_LENGTH) {
    throw new Refusal(422, `the title has from 1 to ${MAX_TITLE_LENGTH} characters`);
  }
  return title;
}

/** Checks a description: 0 to 5,000 characters, kept as written (request 85). */
export function checkLongDescription(input: string): string {
  if ([...input].length > MAX_DESCRIPTION_LENGTH) {
    throw new Refusal(422, `the description has at most ${MAX_DESCRIPTION_LENGTH} characters`);
  }
  return input;
}

/** Checks a description. Returns it with the title and city trimmed. */
export function checkDescription(input: DescriptionInput): Description {
  const title = checkTitle(input.title);
  const city = input.city.trim();
  if (city.length === 0) {
    throw new Refusal(422, 'the city is needed');
  }
  const { capacity, nightlyPrice, cleaningFee } = input;
  if (!Number.isSafeInteger(capacity) || capacity < MIN_CAPACITY || capacity > MAX_CAPACITY) {
    throw new Refusal(422, `the capacity is from ${MIN_CAPACITY} to ${MAX_CAPACITY} guests`);
  }
  if (!Number.isSafeInteger(nightlyPrice) || nightlyPrice < MIN_NIGHTLY_PRICE) {
    throw new Refusal(422, `the nightly price is at least ${MIN_NIGHTLY_PRICE} cents`);
  }
  if (!Number.isSafeInteger(cleaningFee) || cleaningFee < MIN_CLEANING_FEE) {
    throw new Refusal(422, 'the cleaning fee is 0 cents or more');
  }
  const cancellationPolicy = CANCELLATION_POLICIES.find(policy => policy === input.cancellationPolicy);
  if (cancellationPolicy === undefined) {
    throw new Refusal(422, `the cancellation policy is one of ${CANCELLATION_POLICIES.join(', ')}`);
  }
  return { title, city, capacity, nightlyPrice, cleaningFee, cancellationPolicy };
}

/** The form a city is compared in: trimmed, composed, and in lower case, so a search matches whatever the case. */
export function cityKey(city: string): string {
  return city.trim().normalize('NFC').toLowerCase();
}

interface Row {
  id: string;
  host_id: string;
  title: string;
  city: string;
  capacity: number;
  nightly_price: number;
  cleaning_fee: number;
  cancellation_policy: CancellationPolicy;
  status: ListingStatus;
  suspended_by: Suspender | null;
  min_nights: number;
  max_nights: number;
  tourist_tax: number;
  weekly_discount: number;
  monthly_discount: number;
  extra_from_guests: number | null;
  extra_guest_fee: number | null;
  last_minute_within_days: number | null;
  last_minute_percent: number | null;
  booking_mode: BookingMode;
  amenities: string;
  house_rules: string;
  latitude: number | null;
  longitude: number | null;
  min_notice_days: number;
  max_advance_days: number;
  check_in_days: string;
  check_out_days: string;
  organisation_id: string | null;
  verified_at: string | null;
  country: Country;
  currency: string;
  description: string;
  default_language: string;
}

/** A listing's text in a language other than its default, as the database keeps it. */
interface TranslationRow {
  listing_id: string;
  language: string;
  title: string;
  description: string;
}

function toListing(row: Row): Listing {
  return {
    id: row.id,
    hostId: row.host_id,
    title: row.title,
    description: row.description,
    defaultLanguage: row.default_language,
    city: row.city,
    capacity: row.capacity,
    nightlyPrice: row.nightly_price,
    cleaningFee: row.cleaning_fee,
    cancellationPolicy: row.cancellation_policy,
    status: row.status,
    suspendedBy: row.status === 'suspended' ? (row.suspended_by ?? 'host') : null,
    minNights: row.min_nights,
    maxNights: row.max_nights,
    touristTax: row.tourist_tax,
    discounts: { weeklyPercent: row.weekly_discount, monthlyPercent: row.monthly_discount },
    extraGuests:
      row.extra_from_guests === null || row.extra_guest_fee === null
        ? null
        : { fromGuests: row.extra_from_guests, perGuestPerNight: row.extra_guest_fee },
    lastMinute:
      row.last_minute_within_days === null || row.last_minute_percent === null
        ? null
        : { withinDays: row.last_minute_within_days, percent: row.last_minute_percent },
    bookingMode: row.booking_mode,
    amenities: JSON.parse(row.amenities) as Amenity[],
    houseRules: JSON.parse(row.house_rules) as HouseRules,
    location:
      row.latitude === null || row.longitude === null ? null : { latitude: row.latitude, longitude: row.longitude },
    bookingWindow: { minNoticeDays: row.min_notice_days, maxAdvanceDays: row.max_advance_days },
    arrivalDays: {
      checkInDays: JSON.parse(row.check_in_days) as Day[],
      checkOutDays: JSON.parse(row.check_out_days) as Day[],
    },
    organisationId: row.organisation_id,
    country: row.country,
    currency: currencyOf(row.currency),
    verified: row.verified_at !== null,
    verifiedAt: row.verified_at,
  };
}

/**
 * What an account is over a listing: its `host`, a `manager` or a `viewer` of the organisation it is in. An account that is
 * none of these has no standing over it.
 */
export type Standing = 'host' | 'manager' | 'viewer';

/**
 * How far a change reaches: a host alone (the bulk changes of `/hosts/me`), or any manager of the listing's organisation
 * as well (every other change to a listing).
 */
type Scope = 'host' | 'manager';

/**
 * The listings the application keeps, in the database it was given. Only a host, or a manager of its organisation,
 * changes a listing; anyone sees a published one, and the host and the members of its organisation see the others.
 */
export class Listings {
  constructor(
    private readonly database: Database,
    private readonly terms: Terms,
  ) {}

  /**
   * Creates a draft listing for the host and returns its id. The country is one of `COUNTRIES` when given, and France
   * when it is left out (request 84). The currency is one of `CURRENCIES` when given, and euros when it is left out (request 87).
   */
  async create(hostId: string, input: DescriptionInput & { country?: unknown; currency?: unknown }): Promise<string> {
    const description = checkDescription(input);
    const country = input.country === undefined ? DEFAULT_COUNTRY : checkCountry(input.country);
    const currency = input.currency === undefined ? DEFAULT_CURRENCY : checkCurrency(input.currency);
    const id = randomUUID();
    // The listing and its secret calendar address (request 95) are made together, so a listing always has one.
    await inTransaction(this.database, async () => {
      await this.database
        .prepare(
          `INSERT INTO listings (id, host_id, title, city, city_key, capacity, nightly_price, cleaning_fee, cancellation_policy, status, created_at, country, currency)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`,
        )
        .run(
          id,
          hostId,
          description.title,
          description.city,
          cityKey(description.city),
          description.capacity,
          description.nightlyPrice,
          description.cleaningFee,
          description.cancellationPolicy,
          clockIso(),
          country,
          currency,
        );
      await this.database
        .prepare('INSERT INTO calendar_links (listing_id, secret, created_at) VALUES (?, ?, ?)')
        .run(id, newCalendarSecret(), clockIso());
    });
    return id;
  }

  /** The listing, when `viewerId` may see it. Throws a 404 when it does not exist or is hidden from the viewer. */
  async get(id: string, viewerId?: string): Promise<Listing> {
    return this.seen(id, viewerId);
  }

  /** The listing whatever its status and whoever asks, or `undefined` when there is none. For a booking, which reads a stay's listing as it is. */
  async find(id: string): Promise<Listing | undefined> {
    const row = (await this.database.prepare('SELECT * FROM listings WHERE id = ?').get(id)) as unknown as
      Row | undefined;
    return row && toListing(row);
  }

  /** Whether the account is suspended (request 66). */
  async hostSuspended(hostId: string): Promise<boolean> {
    const row = await this.database
      .prepare('SELECT 1 AS found FROM accounts WHERE id = ? AND suspended_at IS NOT NULL')
      .get(hostId);
    return row !== undefined;
  }

  /**
   * Whether a listing is on offer: published, and hosted by an account that is not suspended. Only a listing on offer is found,
   * quoted, held or booked; a suspended host's listing keeps its status and its page.
   */
  async onOffer(listing: Listing): Promise<boolean> {
    return listing.status === 'published' && !(await this.hostSuspended(listing.hostId));
  }

  /** Replaces the description of a listing its host owns, until it is archived. */
  async update(id: string, hostId: string, input: DescriptionInput): Promise<Listing> {
    const listing = await this.changeable(id, hostId);
    const description = checkDescription(input);
    // A new city is a new address: a verification of the old one no longer holds. The same city, in any case, is the same place.
    const cityChanged = cityKey(description.city) !== cityKey(listing.city);
    await this.database
      .prepare(
        `UPDATE listings SET title = ?, city = ?, city_key = ?, capacity = ?, nightly_price = ?, cleaning_fee = ?, cancellation_policy = ?,
            verified_at = CASE WHEN CAST(? AS BOOLEAN) THEN NULL ELSE verified_at END
          WHERE id = ?`,
      )
      .run(
        description.title,
        description.city,
        cityKey(description.city),
        description.capacity,
        description.nightlyPrice,
        description.cleaningFee,
        description.cancellationPolicy,
        cityChanged,
        id,
      );
    return cityChanged ? { ...listing, ...description, ...NOT_VERIFIED } : { ...listing, ...description };
  }

  /**
   * Writes the text of a listing in a language (request 85): its title and description, replacing what the language had. In the
   * default language they are the listing's own title and description. Refused (404, 403 or 409) as any change is, and
   * (422) when the language or a text is not valid; nothing is changed then. Answers the text as it is kept.
   */
  async writeTranslation(
    id: string,
    accountId: string,
    language: unknown,
    input: { title: string; description: string },
  ): Promise<Text> {
    const listing = await this.changeable(id, accountId);
    const tag = checkLanguage(language);
    const title = checkTitle(input.title);
    const description = checkLongDescription(input.description);
    if (tag === listing.defaultLanguage) {
      await this.database
        .prepare('UPDATE listings SET title = ?, description = ? WHERE id = ?')
        .run(title, description, id);
    } else {
      await this.database
        .prepare(
          `INSERT INTO listing_translations (listing_id, language, title, description) VALUES (?, ?, ?, ?)
           ON CONFLICT (listing_id, language) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description`,
        )
        .run(id, tag, title, description);
    }
    return { language: tag, title, description };
  }

  /**
   * Makes a language the default of a listing its host or a manager may change (request 85), one the listing has a text in. The
   * listing's own title and description become that text, and the former default's text is kept as a translation in its language.
   * Refused (404, 403 or 409) as any change is, and (422) when the language is not valid or has no text on the listing; nothing is
   * changed then. Making the default the default again changes nothing.
   */
  async setDefaultLanguage(id: string, accountId: string, language: unknown): Promise<Listing> {
    const listing = await this.changeable(id, accountId);
    const tag = checkLanguage(language);
    if (tag === listing.defaultLanguage) {
      return listing;
    }
    return inTransaction(this.database, async () => {
      const text = await this.database
        .prepare('SELECT title, description FROM listing_translations WHERE listing_id = ? AND language = ?')
        .get<{ title: string; description: string }>(id, tag);
      if (text === undefined) {
        throw new Refusal(422, 'the listing has no text in that language');
      }
      await this.database
        .prepare('DELETE FROM listing_translations WHERE listing_id = ? AND language = ?')
        .run(id, tag);
      await this.database
        .prepare('INSERT INTO listing_translations (listing_id, language, title, description) VALUES (?, ?, ?, ?)')
        .run(id, listing.defaultLanguage, listing.title, listing.description);
      await this.database
        .prepare('UPDATE listings SET default_language = ?, title = ?, description = ? WHERE id = ?')
        .run(tag, text.title, text.description, id);
      return { ...listing, defaultLanguage: tag, title: text.title, description: text.description };
    });
  }

  /**
   * Every language the listing has a text in, the default included, in alphabetical order of tags. The listing must be visible
   * to the viewer: anyone who sees it reads its translations.
   */
  async translations(id: string, viewerId: string | undefined): Promise<Text[]> {
    const listing = await this.seen(id, viewerId);
    const others = (await this.translationsOf([id])).get(id) ?? [];
    return [
      { language: listing.defaultLanguage, title: listing.title, description: listing.description },
      ...others,
    ].sort(byLanguage);
  }

  /**
   * The listings as a reader asks for them in an `Accept-Language` header (request 85): each one's title and description are the
   * text of the best language for the header, and `language` says which. The listings keep their order.
   */
  async inLanguage(found: Listing[], acceptLanguage: string | undefined): Promise<(Listing & { language: string })[]> {
    const others = await this.translationsOf(found.map(listing => listing.id));
    return found.map(listing => {
      const texts: Text[] = [
        { language: listing.defaultLanguage, title: listing.title, description: listing.description },
        ...(others.get(listing.id) ?? []),
      ];
      const language = languageFor(
        texts.map(text => text.language),
        listing.defaultLanguage,
        acceptLanguage,
      );
      const { title, description } = texts.find(text => text.language === language) ?? texts[0];
      return { ...listing, title, description, language };
    });
  }

  /** The texts of the listings named in languages other than their default, by listing id. */
  private async translationsOf(ids: string[]): Promise<Map<string, Text[]>> {
    const texts = new Map<string, Text[]>();
    if (ids.length === 0) {
      return texts;
    }
    const rows = (await this.database
      .prepare('SELECT listing_id, language, title, description FROM listing_translations WHERE listing_id = ANY(?)')
      .all(ids)) as unknown as TranslationRow[];
    for (const row of rows) {
      const listed = texts.get(row.listing_id) ?? [];
      listed.push({ language: row.language, title: row.title, description: row.description });
      texts.set(row.listing_id, listed);
    }
    return texts;
  }

  /**
   * Blocks the nights from `from` up to `to` on a listing the account may change, so nobody can book them.
   * Blocking a night that is already blocked changes nothing.
   */
  async blockNights(id: string, accountId: string, input: NightRange): Promise<void> {
    await this.changeNights([id], accountId, input, 'block', 'manager');
  }

  /**
   * Blocks the nights from `from` up to `to` on each listing named, all or none, for its host alone: when one of them is
   * not the host's, does not exist, is archived, or has a night booked, requested or held in the range, nothing is
   * blocked at all.
   */
  async blockNightsOf(ids: string[], hostId: string, input: NightRange): Promise<void> {
    await this.changeNights(checkListingIds(ids), hostId, input, 'block', 'host');
  }

  /** Frees the nights from `from` up to `to` on a listing the account may change. Freeing a night that is not blocked changes nothing. */
  async freeNights(id: string, accountId: string, input: NightRange): Promise<void> {
    await this.changeNights([id], accountId, input, 'free', 'manager');
  }

  /**
   * The calendar of a listing for a range of nights: one day per night, in date order, saying whether the night
   * can be booked, and its `source`: `import` when an imported event blocks it (request 96), `null` otherwise. The listing must be visible to `viewerId`; a range that is not a valid query is a 400.
   */
  async calendar(id: string, viewerId: string | undefined, input: NightRange): Promise<CalendarDay[]> {
    await this.seen(id, viewerId);
    const range = checkRange(input, 400);
    const now = clockIso();
    const nightsIn = async (source: 'unavailable_nights' | 'imported_nights_now') =>
      new Set(
        (
          (await this.database
            .prepare(`SELECT night FROM ${source}(?) WHERE listing_id = ? AND night >= ? AND night < ?`)
            .all(now, id, range.from, range.to)) as unknown as { night: string }[]
        ).map(row => row.night),
      );
    const unavailable = await nightsIn('unavailable_nights');
    const imported = await nightsIn('imported_nights_now');
    return nightsOf(range).map(date => ({
      date,
      available: !unavailable.has(date),
      source: imported.has(date) ? ('import' as const) : null,
    }));
  }

  /** Sets the shortest and the longest stay a listing its host owns takes, in nights. */
  async setStayLimits(id: string, hostId: string, input: StayLimits): Promise<Listing> {
    const listing = await this.changeable(id, hostId);
    const limits = checkStayLimits(input);
    await this.database
      .prepare('UPDATE listings SET min_nights = ?, max_nights = ? WHERE id = ?')
      .run(limits.minNights, limits.maxNights, id);
    return { ...listing, ...limits };
  }

  /**
   * Sets the notice and the advance of a listing its host owns: the fewest days from today a stay may start, and the most.
   * Refused (422) when either is out of range or the notice is longer than the advance; nothing is changed then.
   */
  async setBookingWindow(id: string, hostId: string, input: BookingWindow): Promise<Listing> {
    const listing = await this.changeable(id, hostId);
    const bookingWindow = checkBookingWindow(input);
    await this.database
      .prepare('UPDATE listings SET min_notice_days = ?, max_advance_days = ? WHERE id = ?')
      .run(bookingWindow.minNoticeDays, bookingWindow.maxAdvanceDays, id);
    return { ...listing, bookingWindow };
  }

  /**
   * Sets the days of the week a stay of a listing its host owns may start on and end on. Each list is non-empty and names
   * days from `DAYS`, none twice. Refused (422) otherwise, and nothing is changed then.
   */
  async setArrivalDays(id: string, hostId: string, input: ArrivalDaysInput): Promise<Listing> {
    const listing = await this.changeable(id, hostId);
    const arrivalDays = checkArrivalDays(input);
    await this.database
      .prepare('UPDATE listings SET check_in_days = ?, check_out_days = ? WHERE id = ?')
      .run(JSON.stringify(arrivalDays.checkInDays), JSON.stringify(arrivalDays.checkOutDays), id);
    return { ...listing, arrivalDays };
  }

  /** Sets the tourist tax per guest and per night, in cents, on a listing its host owns. 0 means no tax. */
  async setTouristTax(id: string, hostId: string, perGuestPerNight: number): Promise<Listing> {
    const listing = await this.changeable(id, hostId);
    if (!Number.isSafeInteger(perGuestPerNight) || perGuestPerNight < MIN_TOURIST_TAX) {
      throw new Refusal(422, 'the tourist tax is 0 cents or more per guest per night');
    }
    await this.database.prepare('UPDATE listings SET tourist_tax = ? WHERE id = ?').run(perGuestPerNight, id);
    return { ...listing, touristTax: perGuestPerNight };
  }

  /**
   * Sets the weekly and the monthly discount of a listing its host owns, each a whole percentage from 0 to 50. Refused
   * (422) when either is outside that range; nothing is changed then.
   */
  async setDiscounts(id: string, hostId: string, input: Discounts): Promise<Listing> {
    const listing = await this.changeable(id, hostId);
    const { weeklyPercent, monthlyPercent } = input;
    for (const percent of [weeklyPercent, monthlyPercent]) {
      if (!Number.isSafeInteger(percent) || percent < MIN_DISCOUNT_PERCENT || percent > MAX_DISCOUNT_PERCENT) {
        throw new Refusal(
          422,
          `a discount is a whole percentage from ${MIN_DISCOUNT_PERCENT} to ${MAX_DISCOUNT_PERCENT}`,
        );
      }
    }
    await this.database
      .prepare('UPDATE listings SET weekly_discount = ?, monthly_discount = ? WHERE id = ?')
      .run(weeklyPercent, monthlyPercent, id);
    return { ...listing, discounts: { weeklyPercent, monthlyPercent } };
  }

  /**
   * Sets the fee per extra guest of a listing: `fromGuests` (a whole number from 1 to 20) are included in the price, each
   * guest above costs `perGuestPerNight` cents (a whole number, 0 or more) a night. Refused (422) otherwise.
   */
  async setExtraGuests(id: string, accountId: string, input: ExtraGuests): Promise<Listing> {
    const listing = await this.changeable(id, accountId);
    const { fromGuests, perGuestPerNight } = input;
    if (!Number.isSafeInteger(fromGuests) || fromGuests < 1 || fromGuests > 20) {
      throw new Refusal(422, 'the guests included are a whole number from 1 to 20');
    }
    if (!Number.isSafeInteger(perGuestPerNight) || perGuestPerNight < 0) {
      throw new Refusal(422, 'the fee per extra guest is 0 cents or more per night');
    }
    await this.database
      .prepare('UPDATE listings SET extra_from_guests = ?, extra_guest_fee = ? WHERE id = ?')
      .run(fromGuests, perGuestPerNight, id);
    return { ...listing, extraGuests: { fromGuests, perGuestPerNight } };
  }

  /**
   * Sets the last-minute discount of a listing its host or a manager of its organisation may change: `percent`, a whole
   * percentage from 0 to 50, off a stay whose check-in is at most `withinDays` (1 to 30) days from today. Refused (422)
   * otherwise, and nothing is changed then.
   */
  async setLastMinute(id: string, accountId: string, input: LastMinute): Promise<Listing> {
    const listing = await this.changeable(id, accountId);
    const { withinDays, percent } = input;
    if (
      !Number.isSafeInteger(withinDays) ||
      withinDays < MIN_LAST_MINUTE_WITHIN_DAYS ||
      withinDays > MAX_LAST_MINUTE_WITHIN_DAYS
    ) {
      throw new Refusal(
        422,
        `the days within which a last-minute discount applies are a whole number from ${MIN_LAST_MINUTE_WITHIN_DAYS} to ${MAX_LAST_MINUTE_WITHIN_DAYS}`,
      );
    }
    if (!Number.isSafeInteger(percent) || percent < MIN_DISCOUNT_PERCENT || percent > MAX_DISCOUNT_PERCENT) {
      throw new Refusal(
        422,
        `a discount is a whole percentage from ${MIN_DISCOUNT_PERCENT} to ${MAX_DISCOUNT_PERCENT}`,
      );
    }
    await this.database
      .prepare('UPDATE listings SET last_minute_within_days = ?, last_minute_percent = ? WHERE id = ?')
      .run(withinDays, percent, id);
    return { ...listing, lastMinute: { withinDays, percent } };
  }

  /**
   * Whether one of the nights of a range is blocked, booked, or held on the listing. The range must be checked already.
   * With a `viewerId`, the viewer's own holds do not count: a traveller may quote and book the nights they hold.
   * Without one, every hold counts, which is what a new hold and a calendar see.
   */
  async hasUnavailableNight(id: string, range: NightRange, viewerId?: string): Promise<boolean> {
    const now = clockIso();
    const row =
      viewerId === undefined
        ? await this.database
            .prepare(
              'SELECT 1 AS found FROM unavailable_nights(?) WHERE listing_id = ? AND night >= ? AND night < ? LIMIT 1',
            )
            .get(now, id, range.from, range.to)
        : await this.database
            .prepare(
              `SELECT 1 AS found FROM (
                 SELECT listing_id, night FROM taken_nights(?)
                 UNION ALL
                 SELECT listing_id, night FROM held_nights_now(?) WHERE traveller_id <> ?
               ) WHERE listing_id = ? AND night >= ? AND night < ? LIMIT 1`,
            )
            .get(now, now, viewerId, id, range.from, range.to);
    return row !== undefined;
  }

  /**
   * Sets the nightly price of the nights from `from` up to `to` on a listing its host owns, at least 100 cents. A later
   * season replaces an earlier one on the nights they share. Answers the prices of the range as they now stand.
   */
  async setSeasonalPrice(id: string, accountId: string, input: SeasonalPriceInput): Promise<NightPrice[]> {
    return (await this.seasonalPrices([id], accountId, input, 'manager'))[0].prices;
  }

  /**
   * Sets the season of the nights from `from` up to `to` on each listing named, for its host alone, all or none, under the
   * refusals of `blockNightsOf` and the price rule of `setSeasonalPrice`. Answers, for each listing in the order named,
   * the prices of the range as they now stand.
   */
  async setSeasonalPricesOf(ids: string[], hostId: string, input: SeasonalPriceInput): Promise<ListingPrices[]> {
    return this.seasonalPrices(ids, hostId, input, 'host');
  }

  private async seasonalPrices(
    ids: string[],
    accountId: string,
    input: SeasonalPriceInput,
    scope: Scope,
  ): Promise<ListingPrices[]> {
    const range = checkRange(input, 422);
    const { nightlyPrice } = input;
    if (!Number.isSafeInteger(nightlyPrice) || nightlyPrice < MIN_NIGHTLY_PRICE) {
      throw new Refusal(422, `the nightly price is at least ${MIN_NIGHTLY_PRICE} cents`);
    }
    const named = checkListingIds(ids);
    const nights = nightsOf(range);
    return inTransaction(this.database, async () => {
      const statement = this.database.prepare(
        'INSERT INTO seasonal_prices (listing_id, night, nightly_price) VALUES (?, ?, ?) ON CONFLICT (listing_id, night) DO UPDATE SET nightly_price = EXCLUDED.nightly_price',
      );
      // Every listing is checked before any is changed: a bulk season is all or none, and its listings must share one currency
      // (request 87), since one nightly price cannot be in two.
      const listed: Listing[] = [];
      for (const id of named) {
        listed.push(await this.changeable(id, accountId, scope));
      }
      if (new Set(listed.map(listing => listing.currency)).size > 1) {
        throw new Refusal(409, 'the listings named are not in one currency, so their season cannot be set at once');
      }
      const answers: ListingPrices[] = [];
      for (const listing of listed) {
        for (const night of nights) {
          await statement.run(listing.id, night, nightlyPrice);
        }
        answers.push({ listingId: listing.id, prices: await this.nightPrices(listing, range) });
      }
      return answers;
    });
  }

  /**
   * Clears the season of the nights from `from` up to `to` on a listing its host owns: those nights go back to the
   * listing's nightly price. Answers the prices of the range as they now stand.
   */
  async clearSeasonalPrices(id: string, accountId: string, input: NightRange): Promise<NightPrice[]> {
    const listing = await this.changeable(id, accountId);
    const range = checkRange(input, 422);
    await this.database
      .prepare('DELETE FROM seasonal_prices WHERE listing_id = ? AND night >= ? AND night < ?')
      .run(id, range.from, range.to);
    return this.nightPrices(listing, range);
  }

  /**
   * Sets the nightly price of each night given on a listing its host or a manager of its organisation may change: each
   * night is a season of one night, so it replaces an earlier season on that night. All or none: a change that fails
   * the checks of `checkNightPrices` sets no night, and so does one on an archived listing. Answers the nights given,
   * in the order given, at the prices now set.
   */
  async setNightPrices(id: string, accountId: string, prices: NightPriceInput[]): Promise<NightPrice[]> {
    const checked = checkNightPrices(prices);
    return inTransaction(this.database, async () => {
      await this.changeable(id, accountId, 'manager');
      const statement = this.database.prepare(
        'INSERT INTO seasonal_prices (listing_id, night, nightly_price) VALUES (?, ?, ?) ON CONFLICT (listing_id, night) DO UPDATE SET nightly_price = EXCLUDED.nightly_price',
      );
      for (const { date, nightlyPrice } of checked) {
        await statement.run(id, date, nightlyPrice);
      }
      return checked.map(({ date, nightlyPrice }) => ({ date, nightlyPrice }));
    });
  }

  /**
   * The price of each night of a range on a listing the viewer may see, one per night in date order: the season's price
   * where a season sets one, otherwise the listing's nightly price. A range that is not a valid query is a 400.
   */
  async prices(id: string, viewerId: string | undefined, input: NightRange): Promise<NightPrice[]> {
    const listing = await this.seen(id, viewerId);
    return this.nightPrices(listing, checkRange(input, 400));
  }

  /** The price of each night of a checked range on a listing, as `prices` gives it. Does not check who may see it. */
  async nightPrices(listing: Listing, range: NightRange): Promise<NightPrice[]> {
    const seasons = new Map(
      (
        (await this.database
          .prepare('SELECT night, nightly_price FROM seasonal_prices WHERE listing_id = ? AND night >= ? AND night < ?')
          .all(listing.id, range.from, range.to)) as unknown as { night: string; nightly_price: number }[]
      ).map(row => [row.night, row.nightly_price]),
    );
    return nightsOf(range).map(date => ({ date, nightlyPrice: seasons.get(date) ?? listing.nightlyPrice }));
  }

  /** Sets how a listing its host owns is booked. Each booking takes the mode of the listing when it is made. */
  async setBookingMode(id: string, hostId: string, mode: string): Promise<Listing> {
    const listing = await this.changeable(id, hostId);
    const bookingMode = BOOKING_MODES.find(known => known === mode);
    if (bookingMode === undefined) {
      throw new Refusal(422, `the booking mode is one of ${BOOKING_MODES.join(', ')}`);
    }
    await this.database.prepare('UPDATE listings SET booking_mode = ? WHERE id = ?').run(bookingMode, id);
    return { ...listing, bookingMode };
  }

  /**
   * Replaces the amenities of a listing its host owns with the set given: none of the earlier ones is kept. Refused
   * (422) for an amenity outside `AMENITIES` or one named twice. The set may be empty, which declares none.
   */
  async setAmenities(id: string, hostId: string, amenities: string[]): Promise<Listing> {
    const listing = await this.changeable(id, hostId);
    const declared = checkAmenities(amenities);
    await this.database.prepare('UPDATE listings SET amenities = ? WHERE id = ?').run(JSON.stringify(declared), id);
    return { ...listing, amenities: declared };
  }

  /** Replaces the house rules of a listing its host owns: pets, smoking, events, and the arrival and departure times. */
  async setHouseRules(id: string, hostId: string, input: HouseRules): Promise<Listing> {
    const listing = await this.changeable(id, hostId);
    const houseRules = checkHouseRules(input);
    await this.database.prepare('UPDATE listings SET house_rules = ? WHERE id = ?').run(JSON.stringify(houseRules), id);
    return { ...listing, houseRules };
  }

  /**
   * Sets the registration number of a listing its host or a manager of its organisation may change, until it is archived (request 79).
   * Refused (422) when it is not 1 to 50 characters, or only spaces; it is kept as given. Answers the number as it is kept. Publishing
   * checks it against the city's rule, and a listing already published is not checked again.
   */
  async setRegistrationNumber(id: string, accountId: string, number: string): Promise<string> {
    await this.changeable(id, accountId);
    const checked = checkRegistrationNumber(number);
    await this.database.prepare('UPDATE listings SET registration_number = ? WHERE id = ?').run(checked, id);
    return checked;
  }

  /** The registration number of a listing as it stands, or `null` until one is given. Read for a listing the viewer can see. */
  async registrationNumberOf(id: string): Promise<string | null> {
    const row = (await this.database
      .prepare('SELECT registration_number FROM listings WHERE id = ?')
      .get(id)) as unknown as { registration_number: string | null } | undefined;
    return row?.registration_number ?? null;
  }

  /**
   * Sets the country of a listing the account may change (its host, or a manager of its organisation; request 84). Refused (422)
   * when the code is not one of `COUNTRIES`. A different country undoes a verification of the listing, as a change of city
   * does; the same country keeps it.
   */
  async setCountry(id: string, accountId: string, input: unknown): Promise<Listing> {
    const listing = await this.changeable(id, accountId);
    const country = checkCountry(input);
    const moved = listing.country !== country;
    await this.database
      .prepare(
        `UPDATE listings SET country = ?,
            verified_at = CASE WHEN CAST(? AS BOOLEAN) THEN NULL ELSE verified_at END
          WHERE id = ?`,
      )
      .run(country, moved, id);
    return moved ? { ...listing, country, ...NOT_VERIFIED } : { ...listing, country };
  }

  /**
   * Sets the currency of a listing the account may change (its host, or a manager of its organisation; request 87). Refused (422)
   * when it is not one of `CURRENCIES`. Once the listing has a booking, whatever its status, or a quote still valid, a different
   * currency is refused (409); the same currency is no change and is kept.
   */
  async setCurrency(id: string, accountId: string, input: unknown): Promise<Listing> {
    const listing = await this.changeable(id, accountId);
    const currency = checkCurrency(input);
    if (currency === listing.currency) {
      return listing;
    }
    const booked = await this.database.prepare('SELECT 1 FROM bookings WHERE listing_id = ? LIMIT 1').get(id);
    const quoted = (await this.database
      .prepare('SELECT valid_until FROM quotes WHERE listing_id = ?')
      .all(id)) as unknown as { valid_until: string }[];
    const now = clockNow();
    if (booked !== undefined || quoted.some(quote => Date.parse(quote.valid_until) > now)) {
      throw new Refusal(409, 'the currency of a listing with a booking or a valid quote cannot be changed');
    }
    await this.database.prepare('UPDATE listings SET currency = ? WHERE id = ?').run(currency, id);
    return { ...listing, currency };
  }

  /**
   * Places a listing its host owns: the latitude and longitude it is given, in degrees. Refused (422) when out of range. A place
   * other than the one it had undoes a verification of the listing; the same place keeps it.
   */
  async setLocation(id: string, hostId: string, input: unknown): Promise<Listing> {
    const listing = await this.changeable(id, hostId);
    const location = checkLocation(input);
    const moved =
      listing.location?.latitude !== location.latitude || listing.location?.longitude !== location.longitude;
    await this.database
      .prepare(
        `UPDATE listings SET latitude = ?, longitude = ?,
            verified_at = CASE WHEN CAST(? AS BOOLEAN) THEN NULL ELSE verified_at END
          WHERE id = ?`,
      )
      .run(location.latitude, location.longitude, moved, id);
    return moved ? { ...listing, location, ...NOT_VERIFIED } : { ...listing, location };
  }

  /**
   * Makes a draft or suspended listing bookable. A listing suspended by moderation is refused (409): an administrator reinstates
   * it (see `reinstate`), and its host or managers publish it no more.
   */
  async publish(id: string, hostId: string): Promise<Listing> {
    // In one transaction with the check of the terms (request 98), so a version published meanwhile is seen by this publication.
    return inTransaction(this.database, () => this.move(id, hostId, ['draft', 'suspended'], 'published'));
  }

  /** Stops a published listing from being booked, until its host publishes it again. */
  async suspend(id: string, hostId: string): Promise<Listing> {
    return this.move(id, hostId, ['published'], 'suspended');
  }

  /**
   * Suspends a listing by moderation, for a report upheld on it (request 65), with the administrator's note. The listing is
   * suspended from any status but archived, which stays archived. The note is kept in the listing's moderation history.
   */
  async suspendForModeration(id: string, administratorId: string, note: string): Promise<void> {
    const listing = await this.find(id);
    if (listing === undefined) {
      throw new Refusal(404, 'there is no such listing');
    }
    if (listing.status === 'archived') {
      return;
    }
    await this.database
      .prepare("UPDATE listings SET status = 'suspended', suspended_by = 'moderation' WHERE id = ?")
      .run(id);
    await this.recordModeration(id, 'suspended', administratorId, note);
  }

  /**
   * Reinstates a listing an administrator suspended by moderation (request 65): it is published again, found and booked as before,
   * with the administrator's note kept in its moderation history. A listing not suspended by moderation is refused (409).
   */
  async reinstate(id: string, administratorId: string, note: string): Promise<Listing> {
    return inTransaction(this.database, async () => {
      const listing = await this.find(id);
      if (listing === undefined) {
        throw new Refusal(404, 'there is no such listing');
      }
      if (listing.suspendedBy !== 'moderation') {
        throw new Refusal(409, 'only a listing suspended by moderation is reinstated');
      }
      await this.database
        .prepare(
          "UPDATE listings SET status = 'published', suspended_by = NULL, published_at = COALESCE(published_at, ?) WHERE id = ?",
        )
        .run(clockIso(), id);
      const at = clockIso();
      await this.recordModeration(id, 'reinstated', administratorId, note);
      await recordDecision(this.database, {
        at,
        adminId: administratorId,
        action: 'listing-reinstated',
        subjectId: id,
        note,
      });
      return { ...listing, status: 'published', suspendedBy: null };
    });
  }

  private async recordModeration(listingId: string, action: string, administratorId: string, note: string) {
    await this.database
      .prepare('INSERT INTO listing_moderation (listing_id, action, note, by_account, at) VALUES (?, ?, ?, ?, ?)')
      .run(listingId, action, note, administratorId, clockIso());
  }

  /** Archives a listing from any state it can be archived from; an archived listing changes no more. */
  async archive(id: string, hostId: string): Promise<Listing> {
    return this.move(id, hostId, ['draft', 'published', 'suspended'], 'archived');
  }

  /**
   * The listings the account hosts, and those of the organisations it is a member of, whatever their status, the most
   * recently created first.
   */
  async mine(accountId: string): Promise<Listing[]> {
    const rows = (await this.database
      .prepare(
        `SELECT * FROM listings
          WHERE host_id = ?
             OR organisation_id IN (SELECT organisation_id FROM organisation_members WHERE account_id = ?)
          ORDER BY created_at DESC, seq DESC`,
      )
      .all(accountId, accountId)) as unknown as Row[];
    return rows.map(toListing);
  }

  /**
   * The published listings in the searched city and/or box that take the guests, in the order a search gives them:
   * the lowest nightly price first, then the listing published first, then by id. The same for everyone.
   * The filters of the search only remove listings from these, so the order of what remains does not change.
   */
  async search(search: Search): Promise<Listing[]> {
    // A search with a stay leaves out a listing whose stay limits the stay breaks, that blocks one of its nights, whose
    // booking window the stay starts outside of, or whose arrival days do not take the stay's check-in or check-out day.
    // A search without dates has no stay, so it leaves out none for these reasons.
    const stay =
      search.checkIn === undefined || search.checkOut === undefined
        ? undefined
        : {
            from: search.checkIn,
            to: search.checkOut,
            nights: nightsBetween(search.checkIn, search.checkOut),
            days: daysFromToday(dayOf(search.checkIn) ?? NaN),
            checkInDay: dayNameOf(dayOf(search.checkIn) ?? NaN),
            checkOutDay: dayNameOf(dayOf(search.checkOut) ?? NaN),
          };
    // The filters: a listing above the highest price is left out; a listing must have every amenity named; and
    // pets, when asked for, must be allowed. A filter that is not given leaves out none.
    const maxPrice = search.maxPrice ?? null;
    // The highest price is in the search's currency (euros when none is given); a search with a highest price keeps only listings in it.
    const priceCurrency = search.currency ?? DEFAULT_CURRENCY;
    const currency = search.currency ?? null;
    // The place: a city, compared in its key, and/or a box of the map. A listing with no location is never in a box.
    const city = search.city === undefined ? null : cityKey(search.city);
    const area = search.area;
    const amenityClauses = search.amenities
      .map(
        () =>
          'AND EXISTS (SELECT 1 FROM json_array_elements_text(listings.amenities::json) AS amenity(value) WHERE amenity.value = ?)',
      )
      .join('\n            ');
    const rows = (await this.database
      .prepare(
        `SELECT * FROM listings
          WHERE status = 'published' AND capacity >= ?
            AND NOT EXISTS (SELECT 1 FROM accounts WHERE accounts.id = listings.host_id AND accounts.suspended_at IS NOT NULL)
            AND (CAST(? AS TEXT) IS NULL OR city_key = CAST(? AS TEXT))
            AND (CAST(? AS INTEGER) = 0 OR (latitude BETWEEN CAST(? AS DOUBLE PRECISION) AND CAST(? AS DOUBLE PRECISION)
                                            AND longitude BETWEEN CAST(? AS DOUBLE PRECISION) AND CAST(? AS DOUBLE PRECISION)))
            AND (CAST(? AS INTEGER) IS NULL OR (min_nights <= CAST(? AS INTEGER) AND max_nights >= CAST(? AS INTEGER)
                 AND NOT EXISTS (SELECT 1 FROM unavailable_nights(?) unavailable
                                  WHERE unavailable.listing_id = listings.id
                                    AND unavailable.night >= ? AND unavailable.night < ?)))
            AND (CAST(? AS INTEGER) IS NULL OR (min_notice_days <= CAST(? AS INTEGER) AND max_advance_days >= CAST(? AS INTEGER)))
            AND (CAST(? AS TEXT) IS NULL OR (EXISTS (SELECT 1 FROM json_array_elements_text(listings.check_in_days::json) AS day(value) WHERE day.value = ?)
                               AND EXISTS (SELECT 1 FROM json_array_elements_text(listings.check_out_days::json) AS day(value) WHERE day.value = ?)))
            AND (CAST(? AS TEXT) IS NULL OR currency = CAST(? AS TEXT))
            AND (CAST(? AS INTEGER) IS NULL OR (currency = CAST(? AS TEXT) AND nightly_price <= CAST(? AS INTEGER)))
            AND (CAST(? AS INTEGER) = 0 OR (listings.house_rules::json ->> 'pets') = 'true')
            ${amenityClauses}
          ORDER BY currency ASC, nightly_price ASC, published_at ASC NULLS FIRST, id ASC`,
      )
      .all(
        search.guests,
        city,
        city,
        area === undefined ? 0 : 1,
        area?.south ?? null,
        area?.north ?? null,
        area?.west ?? null,
        area?.east ?? null,
        stay?.nights ?? null,
        stay?.nights ?? null,
        stay?.nights ?? null,
        clockIso(),
        stay?.from ?? null,
        stay?.to ?? null,
        stay?.days ?? null,
        stay?.days ?? null,
        stay?.days ?? null,
        stay?.checkInDay ?? null,
        stay?.checkInDay ?? null,
        stay?.checkOutDay ?? null,
        currency,
        currency,
        maxPrice,
        priceCurrency,
        maxPrice,
        search.pets ? 1 : 0,
        ...search.amenities,
      )) as unknown as Row[];
    return rows.map(toListing);
  }

  /**
   * Blocks or frees the nights of a range on each listing named, in one transaction: every listing changes or none does.
   * The range is checked after the ownership of each listing, as a single listing always was.
   */
  private async changeNights(
    ids: string[],
    accountId: string,
    input: NightRange,
    change: 'block' | 'free',
    scope: Scope,
  ) {
    const range = checkRange(input, 422);
    const nights = nightsOf(range);
    await inTransaction(this.database, async () => {
      // A booked night stays booked, and a night a request holds stays held: a block that would cover one changes
      // nothing at all. A request whose time has passed holds nothing, so it is ended first.
      await expireRequests(this.database, clockNow());
      await expireHolds(this.database, clockNow());
      const statement =
        change === 'block'
          ? this.database.prepare('INSERT INTO blocked_nights (listing_id, night) VALUES (?, ?) ON CONFLICT DO NOTHING')
          : this.database.prepare('DELETE FROM blocked_nights WHERE listing_id = ? AND night = ?');
      for (const id of ids) {
        await this.changeable(id, accountId, scope);
        if (change === 'block' && (await this.hasBookedNight(id, range))) {
          throw new Refusal(409, 'a booked or requested night cannot be blocked');
        }
        // A night a hold keeps is taken for everyone, the host included, until the hold ends.
        if (change === 'block' && (await this.hasHeldNight(id, range))) {
          throw new Refusal(409, 'a held night cannot be blocked');
        }
        for (const night of nights) {
          await statement.run(id, night);
        }
      }
    });
  }

  /** Whether one of the nights of a range is booked, or held by a request, on the listing. Expired requests must be ended first. */
  private async hasBookedNight(id: string, range: NightRange): Promise<boolean> {
    const row = await this.database
      .prepare('SELECT 1 AS found FROM booked_nights WHERE listing_id = ? AND night >= ? AND night < ? LIMIT 1')
      .get(id, range.from, range.to);
    return row !== undefined;
  }

  /** Whether one of the nights of a range is kept by a hold on the listing. Expired holds must be ended first. */
  private async hasHeldNight(id: string, range: NightRange): Promise<boolean> {
    const row = await this.database
      .prepare('SELECT 1 AS found FROM held_nights WHERE listing_id = ? AND night >= ? AND night < ? LIMIT 1')
      .get(id, range.from, range.to);
    return row !== undefined;
  }

  /**
   * The listing, when the account may change it and it is not archived: an archived listing changes no more. Who may
   * change it is `allowed`'s rule, by `scope`.
   */
  private async changeable(id: string, accountId: string, scope: Scope = 'manager'): Promise<Listing> {
    const listing = await this.allowed(id, accountId, scope);
    if (listing.status === 'archived') {
      throw new Refusal(409, 'an archived listing cannot be changed');
    }
    return listing;
  }

  private async move(id: string, accountId: string, from: ListingStatus[], to: ListingStatus): Promise<Listing> {
    const listing = await this.allowed(id, accountId, 'manager');
    // Publishing needs the current terms accepted by the account that publishes (request 98); a suspension needs nothing.
    if (to === 'published') {
      await this.terms.requireAccepted(accountId);
    }
    if (to === 'published' && listing.suspendedBy === 'moderation') {
      throw new Refusal(409, 'a listing suspended by moderation is reinstated by an administrator');
    }
    if (!from.includes(listing.status)) {
      throw new Refusal(409, `the listing cannot be ${to} from ${listing.status}`);
    }
    // Publishing checks the listing's number against its city's rule (request 79); a listing published before is not checked again.
    if (to === 'published') {
      const rule = await cityRegistrationRule(this.database, cityKey(listing.city));
      checkPublishable(rule, await this.registrationNumberOf(id));
    }
    // The first time a listing is published is kept: a listing published again after a suspension keeps its place.
    const publishedAt = to === 'published' ? clockIso() : null;
    // Only a suspension says who made it: the host's own, here.
    const suspendedBy = to === 'suspended' ? 'host' : null;
    await this.database
      .prepare(
        'UPDATE listings SET status = ?, published_at = COALESCE(published_at, ?), suspended_by = ? WHERE id = ?',
      )
      .run(to, publishedAt, suspendedBy, id);
    return { ...listing, status: to, suspendedBy };
  }

  /**
   * The listing, when the account is its host alone (not a manager of its organisation). A listing the account cannot see
   * is a 404; one it may see but not as its host is a 403. Used for what only a host does: moving a listing into an
   * organisation, and the bulk changes of `/hosts/me`.
   */
  async owned(id: string, hostId: string): Promise<Listing> {
    return this.allowed(id, hostId, 'host');
  }

  /**
   * The listing, when the account may change it as its host or a manager of its organisation, and it is not archived. A
   * listing the account cannot see is a 404; one it may see but not change is a 403.
   */
  async changeableBy(id: string, accountId: string): Promise<Listing> {
    return this.changeable(id, accountId, 'manager');
  }

  /**
   * The listing, when the account is its host or a manager of its organisation, archived or not: what is read rather than
   * changed. A listing the account cannot see is a 404; one it may see but not as a host or a manager is a 403.
   */
  async managedBy(id: string, accountId: string): Promise<Listing> {
    return this.allowed(id, accountId, 'manager');
  }

  /**
   * The listing, when the account may change it under `scope`. A listing the account cannot see is a 404; one it may see
   * but may not change is a 403.
   */
  private async allowed(id: string, accountId: string, scope: Scope): Promise<Listing> {
    const listing = await this.seen(id, accountId);
    const standing = await this.standingOf(listing, accountId);
    const permitted = scope === 'host' ? standing === 'host' : standing === 'host' || standing === 'manager';
    if (!permitted) {
      throw new Refusal(
        403,
        scope === 'host'
          ? 'only the host of a listing can change it'
          : 'only the host or a manager of a listing can change it',
      );
    }
    return listing;
  }

  /**
   * The account's standing over a listing: its host, a manager or a viewer of its organisation, or `undefined` when it
   * has none. Read again on each call, so a member removed, or a manager made a viewer, loses it at once.
   */
  async standingOn(id: string, accountId: string): Promise<Standing | undefined> {
    const row = (await this.database.prepare('SELECT * FROM listings WHERE id = ?').get(id)) as unknown as
      Row | undefined;
    return row === undefined ? undefined : await this.standingOf(toListing(row), accountId);
  }

  /**
   * The listing, when its bookings may be read by the account: its host or a member of its organisation. A listing the
   * account cannot see is a 404; one it sees but may not read the bookings of is a 403.
   */
  async readableBy(id: string, viewerId: string): Promise<Listing> {
    const listing = await this.seen(id, viewerId);
    if ((await this.standingOf(listing, viewerId)) === undefined) {
      throw new Refusal(403, 'only the host or a member of the organisation of a listing can read its bookings');
    }
    return listing;
  }

  private async standingOf(listing: Listing, accountId: string | undefined): Promise<Standing | undefined> {
    if (accountId === undefined) {
      return undefined;
    }
    if (listing.hostId === accountId) {
      return 'host';
    }
    if (listing.organisationId === null) {
      return undefined;
    }
    const row = (await this.database
      .prepare('SELECT role FROM organisation_members WHERE organisation_id = ? AND account_id = ?')
      .get(listing.organisationId, accountId)) as unknown as { role: 'manager' | 'viewer' } | undefined;
    return row?.role;
  }

  private async seen(id: string, viewerId: string | undefined): Promise<Listing> {
    const row = (await this.database.prepare('SELECT * FROM listings WHERE id = ?').get(id)) as unknown as
      Row | undefined;
    const listing = row && toListing(row);
    if (!listing || (listing.status !== 'published' && (await this.standingOf(listing, viewerId)) === undefined)) {
      throw new Refusal(404, 'there is no such listing');
    }
    return listing;
  }
}
