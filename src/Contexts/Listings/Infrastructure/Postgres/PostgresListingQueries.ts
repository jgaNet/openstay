import { IListingQueries } from '@Contexts/Listings/Application/Ports/IListingQueries';
import { ListingView } from '@Contexts/Listings/Application/ReadModel/ListingView';
import {
  IPublishedListingQueries,
  PublishedListing,
  PublishedListingFilters,
} from '@Contexts/Listings/Domain/Listing/Ports/IPublishedListingQueries';
import { IListingTermsQueries, ListingTermsRecord } from '@Contexts/Listings/Domain/Listing/Ports/IListingTermsQueries';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { seenBy, Viewer } from '@Contexts/Listings/Domain/Listing/ListingVisibility';
import { inCatalogueOrder } from '@Contexts/Listings/Domain/Listing/Amenities';
import { NightlyPriceView } from '@Contexts/Listings/Application/ReadModel/NightlyPriceView';
import { NightSpan, NightSpanFields } from '@Contexts/Listings/Domain/Listing/NightSpan';
import { NightlyPrice, nightlyPricesOf, SeasonFields } from '@Contexts/Listings/Domain/Listing/Season';
import { IListingHostQueries, ListingHostRecord } from '@Contexts/Listings/Domain/Listing/Ports/IListingHostQueries';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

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
  latitude: number | null;
  longitude: number | null;
  weekly_discount: number;
  monthly_discount: number;
  booking_window_min_notice: number;
  booking_window_max_advance: number;
  arrival_check_in_days: string;
  arrival_check_out_days: string;
  organisation_id: string | null;
  extra_from_guests: number | null;
  extra_per_guest_per_night: number | null;
  last_minute_within_days: number | null;
  last_minute_percent: number | null;
};

type SeasonRow = {
  from_night: string;
  to_night: string;
  nightly_price: number;
};

function toSeason(row: SeasonRow): SeasonFields {
  return { from: row.from_night, to: row.to_night, nightlyPrice: Number(row.nightly_price) };
}

const COLUMNS =
  'id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy, status, min_nights, max_nights, tourist_tax, booking_mode, amenities, house_pets, house_smoking, house_events, house_check_in_from, house_check_out_before, latitude, longitude, weekly_discount, monthly_discount, booking_window_min_notice, booking_window_max_advance, arrival_check_in_days, arrival_check_out_days, organisation_id, (SELECT from_guests FROM listing_extra_guest_fees WHERE listing_id = listings.id) AS extra_from_guests, (SELECT per_guest_per_night FROM listing_extra_guest_fees WHERE listing_id = listings.id) AS extra_per_guest_per_night, (SELECT within_days FROM listing_last_minute_discounts WHERE listing_id = listings.id) AS last_minute_within_days, (SELECT percent FROM listing_last_minute_discounts WHERE listing_id = listings.id) AS last_minute_percent';

/** What screens read of listings, from the reader connection: committed rows only. */
export class PostgresListingQueries
  implements IListingQueries, IPublishedListingQueries, IListingTermsQueries, IListingHostQueries
{
  constructor(private readonly db: PostgresDatabase) {}

  async findView(id: string): Promise<ListingView | undefined> {
    const row = (await this.db.reader.get(`SELECT ${COLUMNS} FROM listings WHERE id = ?`, id)) as ViewRow | undefined;
    return row ? toView(row) : undefined;
  }

  async hostOf(id: string): Promise<ListingHostRecord | undefined> {
    const row = (await this.db.reader.get('SELECT host_id, organisation_id, status FROM listings WHERE id = ?', id)) as
      { host_id: string; organisation_id: string | null; status: string } | undefined;
    return row
      ? { hostId: row.host_id, organisationId: row.organisation_id, archived: row.status === ListingStatus.ARCHIVED }
      : undefined;
  }

  async listByHost(hostId: string): Promise<ListingView[]> {
    const rows = (await this.db.reader.all(
      `SELECT ${COLUMNS} FROM listings WHERE host_id = ? ORDER BY created_at DESC, seq DESC`,
      hostId,
    )) as ViewRow[];
    return rows.map(toView);
  }

  /** Every listing of the host and of the organisations named, whatever their state, the newest first (see IListingQueries). */
  async listMine(hostId: string, organisationIds: readonly string[]): Promise<ListingView[]> {
    const clauses = ['host_id = ?'];
    const values: string[] = [hostId];
    if (organisationIds.length > 0) {
      clauses.push(`organisation_id IN (${organisationIds.map(() => '?').join(', ')})`);
      values.push(...organisationIds);
    }
    const rows = (await this.db.reader.all(
      `SELECT ${COLUMNS} FROM listings WHERE ${clauses.join(' OR ')} ORDER BY created_at DESC, seq DESC`,
      ...values,
    )) as ViewRow[];
    return rows.map(toView);
  }

  /**
   * The terms of one listing, when the viewer sees it (seenBy, the same rule as the listing's own page): the rule
   * is asked here, in Listings, so the asking context never copies it.
   */
  async visibleTerms(id: string, viewer: Viewer): Promise<ListingTermsRecord | undefined> {
    const row = (await this.db.reader.get(`SELECT ${COLUMNS} FROM listings WHERE id = ?`, id)) as ViewRow | undefined;
    if (!row) return undefined;
    const view = toView(row);
    return seenBy(view, viewer) ? view : undefined;
  }

  /** The listings of a host, whatever their state, by id (see IListingTermsQueries). */
  async hostedBy(hostId: string): Promise<ListingTermsRecord[]> {
    const rows = (await this.db.reader.all(
      `SELECT ${COLUMNS} FROM listings WHERE host_id = ? ORDER BY id`,
      hostId,
    )) as ViewRow[];
    return rows.map(toView);
  }

  /** The nightly price of each night of a range, for a caller who sees the listing (see IListingQueries). */
  async nightlyPrices(id: string, viewer: Viewer, span: NightSpanFields): Promise<NightlyPriceView[] | undefined> {
    return this.pricesVisibleTo(id, viewer, span);
  }

  /** The price of each night of a range, for a caller who sees the listing (see IListingTermsQueries). */
  async visibleNightlyPrices(id: string, viewer: Viewer, span: NightSpanFields): Promise<NightlyPrice[] | undefined> {
    return this.pricesVisibleTo(id, viewer, span);
  }

  /**
   * The nights of the range priced from the listing's nightly price and the seasons that cover them. The seasons are
   * read only for the range, and the seen rule is the one of visibleTerms. A range that is not valid is a programming
   * error here: the callers name ranges they have already checked.
   */
  private async pricesVisibleTo(
    id: string,
    viewer: Viewer,
    span: NightSpanFields,
  ): Promise<NightlyPrice[] | undefined> {
    const row = (await this.db.reader.get(`SELECT ${COLUMNS} FROM listings WHERE id = ?`, id)) as ViewRow | undefined;
    if (!row) return undefined;
    const view = toView(row);
    if (!seenBy(view, viewer)) return undefined;

    const range = NightSpan.from(span);
    if (range.isFailure()) throw new Error(`The range of nights ${span.from} to ${span.to} was not checked`);
    const seasons = (await this.db.reader.all(
      `SELECT from_night, to_night, nightly_price FROM listing_seasons
         WHERE listing_id = ? AND from_night < ? AND to_night > ? ORDER BY from_night`,
      id,
      range.data.to,
      range.data.from,
    )) as SeasonRow[];
    return nightlyPricesOf(view.nightlyPrice, seasons.map(toSeason), range.data);
  }

  /**
   * The order is kept by the query itself (the lowest price, then the first publication, then the id). The price
   * and the pets are filtered by the query; the city is folded in code, since SQLite folds only ASCII case and a
   * city is written in any alphabet; the amenities are read from each listing's list, which is kept in code too.
   */
  async publishedIn(
    city: string | undefined,
    guests: number,
    filters: PublishedListingFilters,
  ): Promise<PublishedListing[]> {
    const wanted = city === undefined ? undefined : foldCase(city);
    const clauses = ['status = ?', 'capacity >= ?'];
    const values: Array<string | number> = [ListingStatus.PUBLISHED, guests];
    if (filters.maxNightlyPrice !== undefined) {
      clauses.push('nightly_price <= ?');
      values.push(filters.maxNightlyPrice);
    }
    if (filters.pets) clauses.push('house_pets = 1');
    // BETWEEN is inclusive on both edges; a listing with no place has NULL coordinates, which never match.
    if (filters.area) {
      clauses.push('latitude BETWEEN ? AND ?', 'longitude BETWEEN ? AND ?');
      values.push(filters.area.south, filters.area.north, filters.area.west, filters.area.east);
    }
    const rows = (await this.db.reader.all(
      `SELECT ${COLUMNS} FROM listings
         WHERE ${clauses.join(' AND ')}
         ORDER BY nightly_price ASC, first_published_at ASC, id ASC`,
      ...values,
    )) as ViewRow[];
    return rows
      .filter(row => wanted === undefined || foldCase(row.city) === wanted)
      .map(toView)
      .filter(listing => filters.amenities.every(name => listing.amenities.includes(name)));
  }
}

function foldCase(text: string): string {
  return text.normalize('NFC').toLocaleLowerCase('en-US');
}

function toView(row: ViewRow): ListingView {
  return {
    id: row.id,
    hostId: row.host_id,
    organisationId: row.organisation_id,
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
    location:
      row.latitude === null || row.longitude === null
        ? null
        : { latitude: Number(row.latitude), longitude: Number(row.longitude) },
    discounts: { weeklyPercent: Number(row.weekly_discount), monthlyPercent: Number(row.monthly_discount) },
    bookingWindow: {
      minNoticeDays: Number(row.booking_window_min_notice),
      maxAdvanceDays: Number(row.booking_window_max_advance),
    },
    arrivalDays: {
      checkInDays: JSON.parse(row.arrival_check_in_days) as string[],
      checkOutDays: JSON.parse(row.arrival_check_out_days) as string[],
    },
    extraGuests:
      row.extra_from_guests === null || row.extra_per_guest_per_night === null
        ? null
        : { fromGuests: Number(row.extra_from_guests), perGuestPerNight: Number(row.extra_per_guest_per_night) },
    lastMinute:
      row.last_minute_within_days === null || row.last_minute_percent === null
        ? null
        : { withinDays: Number(row.last_minute_within_days), percent: Number(row.last_minute_percent) },
  };
}
