import { COUNTRY_TIME_ZONES } from '@Contexts/Listings/Domain/Listing/TimeZone';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { AMENITIES, AmenityName } from '@SharedKernel/Domain/Amenities';
import { SETTINGS, settingsInListOrder } from '@SharedKernel/Domain/ListingSettings';

import {
  IListingQueries,
  ListingFilters,
  ListingPlace,
  LocationReader,
} from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import {
  ListingPhotoView,
  ListingTranslationView,
  ListingVerificationView,
  ListingView,
  VerificationDocumentFileView,
  VerificationDocumentView,
  VerificationRequestView,
} from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { CountryCode } from '@Contexts/Listings/Domain/Listing/Country';
import { chooseLanguage } from '@Contexts/Listings/Domain/Listing/Language';
import { exactLocation, LocationView, publicLocation } from '@Contexts/Listings/Domain/Listing/LocationAsRead';
import { CancellationPolicy } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { SuspendedBy } from '@Contexts/Listings/Domain/Listing/SuspendedBy';

import { NOT_REFUSED } from './PostgresListingPhotoRewrites';
import { ListingChangeView } from '@Contexts/Listings/Domain/Listing/ListingChange';

type Row = {
  id: string;
  host_id: string;
  title: string;
  description: string;
  default_language: string;
  city: string;
  country: string;
  capacity: number;
  bedrooms: number | null;
  beds: number | null;
  bathrooms: number | null;
  house_rules_declared: number | null;
  time_zone: string | null;
  time_zone_by: string | null;
  arrival_instructions: string | null;
  local_tips: string | null;
  nightly_price: number | null;
  free_max_nights: number | null;
  free_card_required: boolean;
  venue_attendees: number | null;
  venue_sleeps: number | null;
  venue_event_types_json: string | null;
  venue_deposit: number | null;
  cleaning_fee: number;
  cancellation_policy: string;
  status: string;
  suspended_by: string | null;
  min_nights: number;
  max_nights: number;
  tourist_tax: number;
  booking_mode: string;
  amenities_json: string;
  settings_json: string;
  proposed_settings_json: string;
  pets: number;
  smoking: number;
  events: number;
  check_in_from: string;
  check_out_before: string;
  latitude: number | null;
  postal_code: string | null;
  longitude: number | null;
  min_notice_days: number;
  max_advance_days: number;
  check_in_days_json: string;
  check_out_days_json: string;
  organisation_id: string | null;
  verified_at: string | null;
  registration_number: string | null;
  currency: string;
  verification_requested_at: string | null;
  verification_refusal_reason: string | null;
  verification_refused_at: string | null;
  unlisted: number;
  visibility: string | null;
};

type TranslationRow = { listing_id: string; language: string; title: string; description: string };

type DocumentRow = { id: string; kind: string; name: string; type: string; size: number; sent_at: string };

type PhotoRow = { listing_id: string; id: string; url: string; type: string; size: number; added_at: string };

/** The listings' read models, read from the table the aggregates are saved to. Created by PostgresListings. */
export class PostgresListingQueries implements IListingQueries {
  async findChanges(listingId: string): Promise<ListingChangeView[]> {
    const rows = await this.database.all<{
      fact: string;
      by_account: string | null;
      details_json: string;
      at: string | null;
    }>(
      'SELECT fact, by_account, details_json, at FROM listing_history WHERE listing_id = ? ORDER BY seq ASC',
      listingId,
    );
    return rows.map(row => ({ fact: row.fact, by: row.by_account, details: JSON.parse(row.details_json), at: row.at }));
  }

  async settingNames(): Promise<string[]> {
    const accepted = await this.database.all<{ name: string }>(
      "SELECT decision_json::jsonb->>'name' AS name FROM setting_proposals WHERE decision_json::jsonb->>'outcome' = 'accepted' ORDER BY seq",
    );
    return [...SETTINGS, ...accepted.map(each => each.name)];
  }

  constructor(private readonly database: PostgresDatabase) {}

  async findView(
    id: string,
    acceptLanguage: string | null = null,
    reader: LocationReader = 'anyone',
  ): Promise<ListingView | null> {
    // The listing's own lock, within a transaction (ADR 217): what another context decides from this view, a currency, a host, an
    // organisation, holds until its commit (ADR 214, I11, I12). A screen's read, outside one, takes none.
    await this.database.lock(`listing:${id}`);
    const row = await this.database.get<Row>('SELECT * FROM listings WHERE id = ?', id);
    if (!row) return null;
    const [view] = await this.toViews([row], acceptLanguage, reader);
    return view;
  }

  /**
   * The listings as read models, each with its title and description in the language the reader is given, and its photos in the host's
   * order, the cover first (feature listing-photos); one query for the translations and one for the photos. Each point is answered to
   * the reader given, `anyone` unless the read is the host's own (ADR 115).
   */
  private async toViews(
    rows: Row[],
    acceptLanguage: string | null,
    reader: LocationReader = 'anyone',
  ): Promise<ListingView[]> {
    if (rows.length === 0) return [];
    const ids = JSON.stringify(rows.map(row => row.id));
    const translations = await this.database.all<TranslationRow>(
      'SELECT listing_id, language, title, description FROM listing_translations WHERE listing_id IN (SELECT value FROM json_array_elements_text(?::json))',
      ids,
    );
    // A photo kept before ADR 157 that the normaliser refused to write again is shown to the listing's people only (ADR 160).
    const photos = await this.database.all<PhotoRow>(
      `SELECT listing_id, id, url, type, size, added_at FROM listing_photos p
        WHERE listing_id IN (SELECT value FROM json_array_elements_text(?::json))
          ${reader === 'host' ? '' : `AND ${NOT_REFUSED}`}
        ORDER BY seq`,
      ids,
    );
    return rows.map(row =>
      toView(
        row,
        translations.filter(each => each.listing_id === row.id),
        photos.filter(each => each.listing_id === row.id),
        acceptLanguage,
        reader,
      ),
    );
  }

  async findTranslations(listingId: string): Promise<ListingTranslationView[]> {
    const row = await this.database.get<Row>('SELECT * FROM listings WHERE id = ?', listingId);
    if (!row) return [];
    const translations = await this.database.all<TranslationRow>(
      'SELECT listing_id, language, title, description FROM listing_translations WHERE listing_id = ?',
      listingId,
    );
    const texts = [
      { language: row.default_language, title: row.title, description: row.description },
      ...translations.map(({ language, title, description }) => ({ language, title, description })),
    ];
    return texts.sort((a, b) => (a.language < b.language ? -1 : a.language > b.language ? 1 : 0));
  }

  async findIdsByOrganisation(organisationId: string): Promise<string[]> {
    const rows = await this.database.all<{ id: string }>(
      'SELECT id FROM listings WHERE organisation_id = ? ORDER BY seq',
      organisationId,
    );
    return rows.map(row => row.id);
  }

  async findHostIds(): Promise<string[]> {
    const rows = await this.database.all<{ host_id: string }>(
      "SELECT DISTINCT host_id FROM listings WHERE status <> 'archived' ORDER BY host_id",
    );
    return rows.map(each => each.host_id);
  }

  async findByHost(hostId: string): Promise<ListingView[]> {
    const rows = await this.database.all<Row>('SELECT * FROM listings WHERE host_id = ? ORDER BY seq DESC', hostId);
    return this.toViews(rows, null);
  }

  async findVerification(listingId: string): Promise<ListingVerificationView | null> {
    const row = await this.database.get<Row>('SELECT * FROM listings WHERE id = ?', listingId);
    if (!row) return null;
    const documents = await this.database.all<DocumentRow>(
      'SELECT id, kind, name, type, size, sent_at FROM listing_verification_documents WHERE listing_id = ? ORDER BY seq',
      listingId,
    );
    // Verified stands over everything; a request pending is read before the refusal it leaves behind.
    const status =
      row.verified_at !== null
        ? 'verified'
        : row.verification_requested_at !== null
          ? 'pending'
          : row.verification_refused_at !== null
            ? 'refused'
            : 'none';
    return {
      status,
      documents: documents.map(toDocumentView),
      requestedAt: row.verification_requested_at,
      refusalReason: status === 'refused' ? row.verification_refusal_reason : null,
      refusedAt: status === 'refused' ? row.verification_refused_at : null,
      verifiedAt: row.verified_at,
    };
  }

  async findPendingVerificationRequests(): Promise<VerificationRequestView[]> {
    const rows = await this.database.all<{
      id: string;
      title: string;
      host_id: string;
      verification_requested_at: string;
    }>(
      `SELECT id, title, host_id, verification_requested_at FROM listings
        WHERE verification_requested_at IS NOT NULL
        ORDER BY verification_requested_at COLLATE "C" ASC, id COLLATE "C" ASC`,
    );
    if (rows.length === 0) return [];
    const documents = await this.database.all<DocumentRow & { listing_id: string }>(
      `SELECT listing_id, id, kind, name, type, size, sent_at FROM listing_verification_documents
        WHERE listing_id IN (SELECT value FROM json_array_elements_text(?::json)) ORDER BY seq`,
      JSON.stringify(rows.map(row => row.id)),
    );
    return rows.map(row => ({
      listingId: row.id,
      title: row.title,
      hostId: row.host_id,
      requestedAt: row.verification_requested_at,
      documents: documents.filter(document => document.listing_id === row.id).map(toDocumentView),
    }));
  }

  async findVerificationDocumentFile(
    listingId: string,
    documentId: string,
  ): Promise<VerificationDocumentFileView | null> {
    const row = await this.database.get<{ type: string; bytes: Buffer }>(
      `SELECT f.type, f.bytes
         FROM listing_verification_documents d JOIN listing_verification_document_files f ON f.id = d.id
        WHERE d.listing_id = ? AND d.id = ?`,
      listingId,
      documentId,
    );
    if (!row) return null;
    return { type: row.type, bytes: new Uint8Array(row.bytes) };
  }

  async findByHostOrOrganisations(hostId: string, organisationIds: string[]): Promise<ListingView[]> {
    const rows = await this.database.all<Row>(
      'SELECT * FROM listings WHERE host_id = ? OR organisation_id IN (SELECT value FROM json_array_elements_text(?::json)) ORDER BY seq DESC',
      hostId,
      JSON.stringify(organisationIds),
    );
    return this.toViews(rows, null, 'host');
  }

  async findPublished(
    place: ListingPlace,
    guests: number,
    filters: ListingFilters,
    acceptLanguage: string | null = null,
  ): Promise<ListingView[]> {
    // The order is the port's: by currency, in the order of its code, then cheapest first, then first published, then id, compared byte by byte. The city and the
    // amenities and the settings are matched in JavaScript so that the city's case folds the same way beyond ASCII, and the amenities are
    // read from their JSON column. The price, the pets and the area are filtered in SQL, where the columns are; a NULL
    // place never satisfies the area's BETWEEN, so a listing with no location is never in one. Filters only remove.
    // A currency asked keeps only the listings priced in it; a highest price is in the search's currency, the euro when
    // none is asked, and keeps only the listings priced in that currency: two currencies are never compared (ADR 86).
    // A listing kept out of the search on its own, a unit of a room type, is never found here: its type is searched (ADR 109).
    // Nor is one its host unlisted (the unlisted-listing storm): its page, its quotes and its bookings work as before.
    // The area is matched against the point the host set, and each point is answered as anyone reads it (ADR 115).
    const params: (number | string)[] = [guests];
    const currency = filters.currency ?? (filters.maxNightlyPrice === null ? null : 'EUR');
    const currencyClause = currency === null ? '' : 'AND currency = ?';
    if (currency !== null) params.push(currency);
    // A free listing costs nothing: it is under any highest price, and the cheapest of its currency (the free-hosting storm).
    const priceClause =
      filters.maxNightlyPrice === null ? '' : 'AND (free_max_nights IS NOT NULL OR nightly_price <= ?)';
    const freeClause = filters.free ? 'AND free_max_nights IS NOT NULL' : '';
    // A venue is found with the homes, and the guests a search names are the people it receives (the event-venues storm).
    const venuesClause = filters.venues || filters.eventType ? 'AND venue_attendees IS NOT NULL' : '';
    if (filters.maxNightlyPrice !== null) params.push(filters.maxNightlyPrice);
    const petsClause = filters.petsAllowed ? 'AND pets = 1' : '';
    const areaClause = place.area ? 'AND latitude BETWEEN ? AND ? AND longitude BETWEEN ? AND ?' : '';
    if (place.area) params.push(place.area.south, place.area.north, place.area.west, place.area.east);
    // A region is the listings of its country whose postal code starts with one of its prefixes; a NULL postal code is in none.
    const codes = place.postalCodes ?? null;
    const postalClause = codes
      ? `AND country = ? AND (${codes.prefixes.length ? codes.prefixes.map(() => 'postal_code LIKE ?').join(' OR ') : 'FALSE'})`
      : '';
    if (codes) params.push(codes.country, ...codes.prefixes.map(prefix => `${prefix.replace(/[%_\\]/g, '')}%`));
    const rows = await this.database.all<Row>(
      `SELECT * FROM listings
        WHERE status = 'published' AND unlisted = 0 AND visibility IS DISTINCT FROM 'unlisted' AND COALESCE(venue_attendees, capacity) >= ? ${currencyClause} ${priceClause} ${freeClause} ${venuesClause} ${petsClause} ${areaClause} ${postalClause}
        ORDER BY currency COLLATE "C" ASC, CASE WHEN free_max_nights IS NOT NULL THEN 0 ELSE nightly_price END ASC, first_published_at COLLATE "C" ASC NULLS FIRST, id COLLATE "C" ASC`,
      ...params,
    );
    const wanted = place.city === null ? null : place.city.toLowerCase();
    return (await this.toViews(rows, acceptLanguage))
      .filter(listing => wanted === null || listing.city.toLowerCase() === wanted)
      .filter(listing => !filters.eventType || (listing.eventVenue?.eventTypes ?? []).includes(filters.eventType))
      .filter(listing => filters.amenities.every(name => listing.amenities.includes(name)))
      .filter(listing => filters.settings.every(name => listing.settings.includes(name)));
  }
}

function toView(
  row: Row,
  translations: TranslationRow[],
  photos: PhotoRow[],
  acceptLanguage: string | null,
  reader: LocationReader,
): ListingView {
  const language = chooseLanguage(
    acceptLanguage,
    [row.default_language, ...translations.map(each => each.language)],
    row.default_language,
  );
  const text =
    language === row.default_language
      ? { title: row.title, description: row.description }
      : (translations.find(each => each.language === language) ?? { title: row.title, description: row.description });
  return {
    id: row.id,
    hostId: row.host_id,
    title: text.title,
    description: text.description,
    language,
    defaultLanguage: row.default_language,
    city: row.city,
    country: row.country as CountryCode,
    capacity: row.capacity,
    bedrooms: row.bedrooms,
    beds: row.beds,
    bathrooms: row.bathrooms,
    nightlyPrice: row.nightly_price,
    free: row.free_max_nights !== null,
    freeMaxNights: row.free_max_nights,
    freeCardRequired: row.free_card_required === true,
    eventVenue:
      row.venue_attendees === null
        ? null
        : {
            attendees: row.venue_attendees,
            sleeps: row.venue_sleeps ?? 0,
            eventTypes: JSON.parse(row.venue_event_types_json ?? '[]') as string[],
            deposit: row.venue_deposit ?? 0,
          },
    cleaningFee: row.cleaning_fee,
    currency: row.currency,
    cancellationPolicy: row.cancellation_policy as CancellationPolicy,
    status: row.status as ListingStatus,
    suspendedBy: row.suspended_by as SuspendedBy | null,
    minNights: row.min_nights,
    maxNights: row.max_nights,
    touristTax: row.tourist_tax,
    bookingMode: row.booking_mode,
    amenities: amenitiesInListOrder(JSON.parse(row.amenities_json) as string[]),
    settings: settingsInListOrder(JSON.parse(row.settings_json) as string[]),
    proposedSettings: (JSON.parse(row.proposed_settings_json) as { wording: string; family: string }[]).map(each => ({
      wording: each.wording,
      family: each.family,
    })),
    houseRules: {
      pets: row.pets === 1,
      smoking: row.smoking === 1,
      events: row.events === 1,
      checkInFrom: row.check_in_from,
      checkOutBefore: row.check_out_before,
    },
    houseRulesDeclared: row.house_rules_declared === 1,
    timeZone: row.time_zone ?? COUNTRY_TIME_ZONES[row.country as CountryCode] ?? COUNTRY_TIME_ZONES.FR,
    timeZoneSet: row.time_zone !== null && row.time_zone_by !== 'location',
    timeZoneFrom: row.time_zone === null ? 'country' : row.time_zone_by === 'location' ? 'location' : 'host',
    // Private: to the host side's own reads only (feature arrival-held-payout).
    arrivalInstructions: reader === 'host' ? row.arrival_instructions : null,
    // Private, as the arrival instructions (feature local-tips).
    localTips: reader === 'host' ? (row.local_tips ?? null) : null,
    visibility: reader === 'host' ? (row.visibility ?? 'listed') : null,
    visibilitySet: reader === 'host' && row.visibility !== null,
    location: locationOf(row, reader),
    bookingWindow: { minNoticeDays: row.min_notice_days, maxAdvanceDays: row.max_advance_days },
    arrivalDays: {
      checkInDays: JSON.parse(row.check_in_days_json) as string[],
      checkOutDays: JSON.parse(row.check_out_days_json) as string[],
    },
    organisationId: row.organisation_id,
    verified: row.verified_at !== null,
    verifiedAt: row.verified_at,
    registrationNumber: row.registration_number,
    photos: photos.map(toPhotoView),
  };
}

/** The point as `reader` is answered it (ADR 115): exactly to its host and of a unit of a room type, moved for anyone else. */
function locationOf(row: Row, reader: LocationReader): LocationView | null {
  if (row.latitude === null || row.longitude === null) return null;
  const point = { latitude: row.latitude, longitude: row.longitude };
  return reader === 'host'
    ? { ...exactLocation(point), postalCode: row.postal_code ?? null }
    : publicLocation(row.id, point, row.unlisted === 1);
}

function toPhotoView({ id, url, type, size, added_at }: PhotoRow): ListingPhotoView {
  return { id, url, type, size, addedAt: added_at };
}

function toDocumentView({ id, kind, name, type, size, sent_at }: DocumentRow): VerificationDocumentView {
  return { id, kind, name, type, size, sentAt: sent_at };
}

/** The amenities are kept in the order the host gave them, and read in the order of the fixed list. */
function amenitiesInListOrder(names: string[]): string[] {
  return [...names].sort((a, b) => AMENITIES.indexOf(a as AmenityName) - AMENITIES.indexOf(b as AmenityName));
}
