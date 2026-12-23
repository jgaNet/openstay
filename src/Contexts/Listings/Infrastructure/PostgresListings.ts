import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Listing, ListingSnapshot } from '@Contexts/Listings/Domain/Listing/Listing';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ListingChange } from '@Contexts/Listings/Domain/Listing/ListingChange';
import { Clock } from '@SharedKernel/Application/Clock';

import { LISTING_PHOTO_REWRITES_SCHEMA } from './PostgresListingPhotoRewrites';

/**
 * `seq` is the order the listings were created in: the host's list reads it newest first. The columns the later features
 * added are added with `ADD COLUMN IF NOT EXISTS`, so a database made before a feature gets them with the unset values
 * the feature names, and a database made after it has them already: the same statements serve both.
 *
 * - the stay limits: a listing made before them gets the unset limits, 1 and 365;
 * - the tourist tax: a listing made before it gets no tax, 0, until its host declares one;
 * - the booking mode: a listing made before it gets `instant`, the mode every listing has until its host sets one;
 * - the location: a listing made before it gets no place, `NULL`, until its host places it;
 * - the discounts and the seasons (ADR 45): they are Pricing's now. Their columns and their table stay, so that Pricing's copy
 *   reads them once for each listing it has no prices of; Listings no longer writes or reads them;
 * - the booking window: a listing made before it gets 0 and 365, the window every listing has until its host sets one;
 * - the arrival days: a listing made before them gets every day, for a start and for an end, until its host sets them;
 * - the organisation: a listing made before it gets no organisation, `NULL`, until its host moves it into one;
 * - the amenities and the house rules: a listing made before them gets none, and the unset rules: 15:00 and 11:00;
 * - the settings (ADR 122): a listing made before them gets none, `[]`, until its host declares them;
 * - who suspended it: a listing made before it that is suspended was suspended by its host, and the rest have none, `NULL`;
 * - the verification (feature 70): a listing made before it is not verified, `NULL`, until an administrator verifies it;
 * - the registration number (feature 79): a listing made before it has none, `NULL`, until its host sets one;
 * - the country (feature 84): a listing made before it is in France, `FR`, until its host sets another;
 * - the languages (feature 85): a listing made before them is written in English, `en`, its own description is empty, and it
 *   has no translation; the translations of a listing are in their own table, one row per language, replaced when it is saved;
 * - the verification request (feature 106): a listing made before it has no request, no refusal and no document, `NULL` and none;
 *   the documents of a listing are in their own table, one row per document, replaced when it is saved, their bytes apart in
 *   `listing_verification_document_files` (PostgresVerificationDocumentFiles), under the document's id;
 * - the search state (ADR 109): a listing made before units is searched on its own, `0`, until it becomes a unit of a room type.
 */
export const LISTINGS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS listings (
    seq SERIAL PRIMARY KEY,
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
    settings_json TEXT NOT NULL DEFAULT '[]',
    pets INTEGER NOT NULL DEFAULT 0,
    smoking INTEGER NOT NULL DEFAULT 0,
    events INTEGER NOT NULL DEFAULT 0,
    check_in_from TEXT NOT NULL DEFAULT '15:00',
    check_out_before TEXT NOT NULL DEFAULT '11:00',
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    postal_code TEXT,
    weekly_discount_percent INTEGER NOT NULL DEFAULT 0,
    monthly_discount_percent INTEGER NOT NULL DEFAULT 0,
    min_notice_days INTEGER NOT NULL DEFAULT 0,
    max_advance_days INTEGER NOT NULL DEFAULT 365,
    check_in_days_json TEXT NOT NULL DEFAULT '["monday","tuesday","wednesday","thursday","friday","saturday","sunday"]',
    check_out_days_json TEXT NOT NULL DEFAULT '["monday","tuesday","wednesday","thursday","friday","saturday","sunday"]',
    organisation_id TEXT,
    suspended_by TEXT,
    verified_at TEXT,
    registration_number TEXT,
    country TEXT NOT NULL DEFAULT 'FR',
    version INTEGER NOT NULL
  );
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS min_nights INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS max_nights INTEGER NOT NULL DEFAULT 365;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS tourist_tax INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS booking_mode TEXT NOT NULL DEFAULT 'instant';
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS amenities_json TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS settings_json TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS pets INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS smoking INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS events INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS check_in_from TEXT NOT NULL DEFAULT '15:00';
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS check_out_before TEXT NOT NULL DEFAULT '11:00';
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS postal_code TEXT;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS weekly_discount_percent INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS monthly_discount_percent INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS min_notice_days INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS max_advance_days INTEGER NOT NULL DEFAULT 365;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS check_in_days_json TEXT NOT NULL DEFAULT '["monday","tuesday","wednesday","thursday","friday","saturday","sunday"]';
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS check_out_days_json TEXT NOT NULL DEFAULT '["monday","tuesday","wednesday","thursday","friday","saturday","sunday"]';
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS organisation_id TEXT;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS suspended_by TEXT;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS verified_at TEXT;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS registration_number TEXT;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS country TEXT NOT NULL DEFAULT 'FR';
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS default_language TEXT NOT NULL DEFAULT 'en';
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'EUR';
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS verification_requested_at TEXT;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS verification_refusal_reason TEXT;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS verification_refused_at TEXT;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS unlisted INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS bedrooms INTEGER;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS beds INTEGER;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS bathrooms INTEGER;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS house_rules_declared INTEGER;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS time_zone TEXT;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS time_zone_by TEXT;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS arrival_instructions TEXT;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS local_tips TEXT;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS proposed_settings_json TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS photo_upload_link_json TEXT;
  CREATE TABLE IF NOT EXISTS photo_upload_links (
    secret TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL
  );
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS visibility TEXT;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS free_max_nights INTEGER;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS free_card_required BOOLEAN NOT NULL DEFAULT FALSE;
  -- An event venue: the people it receives, null for a listing that is not one; those it sleeps, the events it takes, its deposit.
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS venue_attendees INTEGER;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS venue_sleeps INTEGER;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS venue_event_types_json TEXT;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS venue_deposit INTEGER;
  CREATE INDEX IF NOT EXISTS listings_by_host ON listings (host_id, seq);
  CREATE TABLE IF NOT EXISTS listing_seasonal_prices (
    listing_id TEXT NOT NULL REFERENCES listings (id),
    night TEXT NOT NULL,
    nightly_price INTEGER NOT NULL,
    PRIMARY KEY (listing_id, night)
  );
  CREATE TABLE IF NOT EXISTS listing_translations (
    listing_id TEXT NOT NULL REFERENCES listings (id),
    language TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    PRIMARY KEY (listing_id, language)
  );
  CREATE TABLE IF NOT EXISTS listing_verification_documents (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    listing_id TEXT NOT NULL REFERENCES listings (id),
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    size INTEGER NOT NULL,
    sent_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS listing_verification_documents_by_listing ON listing_verification_documents (listing_id, seq);
  CREATE TABLE IF NOT EXISTS listing_photos (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    listing_id TEXT NOT NULL REFERENCES listings (id),
    key TEXT NOT NULL,
    url TEXT NOT NULL,
    type TEXT NOT NULL,
    size INTEGER NOT NULL,
    added_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS listing_photos_by_listing ON listing_photos (listing_id, seq);
  ALTER TABLE listing_photos ADD COLUMN IF NOT EXISTS source TEXT;
  ALTER TABLE listing_photos ADD COLUMN IF NOT EXISTS sha256 TEXT;
`;

/** What changed the listings table once (ADR 209): the house rules a listing made before them was taken to have, who suspended one, and a listing with no price. */
export const LISTINGS_MIGRATIONS: [id: string, sql: string][] = [
  [
    '2026-12-07-listings-house-rules-and-suspension',
    `
  UPDATE listings SET house_rules_declared = CASE WHEN status = 'draft' THEN 0 ELSE 1 END WHERE house_rules_declared IS NULL;
  UPDATE listings SET suspended_by = 'host' WHERE status = 'suspended' AND suspended_by IS NULL;
`,
  ],
  [
    '2026-12-10-listings-without-a-price',
    `
  -- A listing may have no price yet, and a free listing has none; free_max_nights is null for a paid one (the free-hosting storm).
  ALTER TABLE listings ALTER COLUMN nightly_price DROP NOT NULL;
`,
  ],
];

/**
 * Every change of a listing, with the account that made it (null for the platform), its details and when, in the order it
 * happened (`seq`). Written with the listing, in the same transaction (ADR 167). A read model of the listing's own facts.
 */
export const LISTING_HISTORY_SCHEMA = `
  CREATE TABLE IF NOT EXISTS listing_history (
    seq BIGSERIAL PRIMARY KEY,
    listing_id TEXT NOT NULL,
    fact TEXT NOT NULL,
    by_account TEXT,
    details_json TEXT NOT NULL DEFAULT '{}',
    at TEXT
  );
  CREATE INDEX IF NOT EXISTS listing_history_by_listing ON listing_history (listing_id);
`;

/**
 * The history came after the listings (ADR 167): a listing that has none is told drafted by its host — at its first publication
 * when it has one, the store knowing no earlier time, undated otherwise — and published at its first publication, by its host.
 * It gives entries only to a listing with no history, so it adds nothing once every listing has one.
 */
export const LISTING_HISTORY_BACKFILL = `
  INSERT INTO listing_history (listing_id, fact, by_account, details_json, at)
  SELECT l.id, e.fact, l.host_id, '{}', l.first_published_at
  FROM listings l
  CROSS JOIN (VALUES (1, 'ListingDrafted'), (2, 'ListingPublished')) AS e(n, fact)
  WHERE NOT EXISTS (SELECT 1 FROM listing_history h WHERE h.listing_id = l.id)
    AND (e.n = 1 OR l.first_published_at IS NOT NULL)
  ORDER BY l.seq ASC, e.n ASC;
`;

type Row = {
  id: string;
  host_id: string;
  title: string;
  city: string;
  capacity: number;
  nightly_price: number | null;
  cleaning_fee: number;
  cancellation_policy: string;
  status: string;
  first_published_at: string | null;
  min_nights: number;
  max_nights: number;
  tourist_tax: number;
  booking_mode: string;
  amenities_json: string;
  settings_json: string;
  proposed_settings_json: string;
  photo_upload_link_json: string | null;
  pets: number;
  smoking: number;
  events: number;
  check_in_from: string;
  check_out_before: string;
  latitude: number | null;
  longitude: number | null;
  postal_code: string | null;
  min_notice_days: number;
  max_advance_days: number;
  check_in_days_json: string;
  check_out_days_json: string;
  organisation_id: string | null;
  suspended_by: string | null;
  verified_at: string | null;
  registration_number: string | null;
  country: string;
  default_language: string;
  bedrooms: number | null;
  beds: number | null;
  bathrooms: number | null;
  house_rules_declared: number | null;
  time_zone: string | null;
  time_zone_by: string | null;
  arrival_instructions: string | null;
  local_tips: string | null;
  free_max_nights: number | null;
  free_card_required: boolean;
  venue_attendees: number | null;
  venue_sleeps: number | null;
  venue_event_types_json: string | null;
  venue_deposit: number | null;
  currency: string;
  description: string;
  verification_requested_at: string | null;
  verification_refusal_reason: string | null;
  verification_refused_at: string | null;
  unlisted: number;
  visibility: string | null;
  version: number;
};

type TranslationRow = { listing_id: string; language: string; title: string; description: string };

type DocumentRow = {
  listing_id: string;
  id: string;
  kind: string;
  name: string;
  type: string;
  size: number;
  sent_at: string;
};

type PhotoRow = {
  listing_id: string;
  id: string;
  key: string;
  url: string;
  type: string;
  size: number;
  added_at: string;
  source: string | null;
  sha256: string | null;
};

/**
 * The listings in the database. The version is the optimistic-concurrency check (ADR 8): a listing read at
 * version n is stored at n + 1 only if its row is still at n, and otherwise the save is a conflict the
 * handler re-decides.
 */
export class PostgresListings implements IListingRepository {
  constructor(
    private readonly database: PostgresDatabase,
    /** The one clock (DOMAIN-ONE-CLOCK): the time each change of the listing's history is stored at (ADR 167). */
    private readonly clock: Clock,
  ) {
    database.declare('listings', LISTINGS_SCHEMA);
    for (const [id, sql] of LISTINGS_MIGRATIONS) database.migration(id, 'listings', sql);
    database.declare('listings', LISTING_HISTORY_SCHEMA);
    database.migration('2026-12-17-listing-history-backfill', 'listings', LISTING_HISTORY_BACKFILL);
    // The read models read which photos the backfill refused (ADR 160): the table is there wherever the listings are.
    database.migration('2026-12-16-listing-photo-rewrites', 'listings', LISTING_PHOTO_REWRITES_SCHEMA);
  }

  /**
   * Within a transaction, the listing is the reader's until the commit (ADR 217), as its view is to the other contexts: a change of
   * currency waits for a quote or a booking being made, and the reverse (ADR 214, I11); a move to an organisation waits for a refund
   * its managers decide (I12).
   */
  async findById(id: string): Promise<Listing | null> {
    await this.database.lock(`listing:${id}`);
    const row = await this.database.get<Row>('SELECT * FROM listings WHERE id = ?', id);
    if (!row) return null;
    const translations = await this.translationsOf([row.id]);
    const documents = await this.documentsOf([row.id]);
    const photos = await this.photosOf([row.id]);
    return Listing.fromSnapshot(
      toSnapshot(row, translations.get(row.id) ?? [], documents.get(row.id) ?? [], photos.get(row.id) ?? []),
    );
  }

  async findByPhotoUploadLink(secret: string): Promise<Listing | null> {
    const link = await this.database.get<{ listing_id: string }>(
      'SELECT listing_id FROM photo_upload_links WHERE secret = ?',
      secret,
    );
    return link ? this.findById(link.listing_id) : null;
  }

  async findByHost(hostId: string): Promise<Listing[]> {
    const rows = await this.database.all<Row>('SELECT * FROM listings WHERE host_id = ? ORDER BY seq', hostId);
    const translations = await this.translationsOf(rows.map(row => row.id));
    const documents = await this.documentsOf(rows.map(row => row.id));
    const photos = await this.photosOf(rows.map(row => row.id));
    return rows.map(row =>
      Listing.fromSnapshot(
        toSnapshot(row, translations.get(row.id) ?? [], documents.get(row.id) ?? [], photos.get(row.id) ?? []),
      ),
    );
  }

  async findProposing(key: string): Promise<Listing[]> {
    const rows = await this.database.all<Row>(
      'SELECT * FROM listings WHERE proposed_settings_json::jsonb @> ?::jsonb ORDER BY seq',
      JSON.stringify([{ key }]),
    );
    const ids = rows.map(row => row.id);
    const translations = await this.translationsOf(ids);
    const documents = await this.documentsOf(ids);
    const photos = await this.photosOf(ids);
    return rows.map(row =>
      Listing.fromSnapshot(
        toSnapshot(row, translations.get(row.id) ?? [], documents.get(row.id) ?? [], photos.get(row.id) ?? []),
      ),
    );
  }

  /** The photos of the listings given, by listing, in the host's order: one query for all of them (feature listing-photos). */
  private async photosOf(ids: string[]): Promise<Map<string, PhotoRow[]>> {
    const byListing = new Map<string, PhotoRow[]>();
    if (ids.length === 0) return byListing;
    const rows = await this.database.all<PhotoRow>(
      'SELECT listing_id, id, key, url, type, size, added_at, source, sha256 FROM listing_photos WHERE listing_id IN (SELECT value FROM json_array_elements_text(?::json)) ORDER BY seq',
      JSON.stringify(ids),
    );
    for (const row of rows) byListing.set(row.listing_id, [...(byListing.get(row.listing_id) ?? []), row]);
    return byListing;
  }

  /** The verification documents of the listings given, by listing, in the order sent: one query for all of them. */
  private async documentsOf(ids: string[]): Promise<Map<string, DocumentRow[]>> {
    const byListing = new Map<string, DocumentRow[]>();
    if (ids.length === 0) return byListing;
    const rows = await this.database.all<DocumentRow>(
      'SELECT listing_id, id, kind, name, type, size, sent_at FROM listing_verification_documents WHERE listing_id IN (SELECT value FROM json_array_elements_text(?::json)) ORDER BY seq',
      JSON.stringify(ids),
    );
    for (const row of rows) byListing.set(row.listing_id, [...(byListing.get(row.listing_id) ?? []), row]);
    return byListing;
  }

  /** The translations of the listings given, by listing: one query for all of them. */
  private async translationsOf(ids: string[]): Promise<Map<string, TranslationRow[]>> {
    const byListing = new Map<string, TranslationRow[]>();
    if (ids.length === 0) return byListing;
    const rows = await this.database.all<TranslationRow>(
      'SELECT listing_id, language, title, description FROM listing_translations WHERE listing_id IN (SELECT value FROM json_array_elements_text(?::json))',
      JSON.stringify(ids),
    );
    for (const row of rows) byListing.set(row.listing_id, [...(byListing.get(row.listing_id) ?? []), row]);
    return byListing;
  }

  async save(listing: Listing): Promise<IResult<undefined>> {
    const s = listing.toSnapshot();

    if (listing.version === 0) {
      await this.database.run(
        'INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy, status, first_published_at, min_nights, max_nights, tourist_tax, booking_mode, amenities_json, settings_json, pets, smoking, events, check_in_from, check_out_before, latitude, longitude, postal_code, min_notice_days, max_advance_days, check_in_days_json, check_out_days_json, organisation_id, suspended_by, verified_at, registration_number, country, default_language, description, currency, verification_requested_at, verification_refusal_reason, verification_refused_at, unlisted, visibility, bedrooms, beds, bathrooms, house_rules_declared, time_zone, time_zone_by, arrival_instructions, local_tips, free_max_nights, free_card_required, venue_attendees, venue_sleeps, venue_event_types_json, venue_deposit, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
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
        JSON.stringify(s.settings),
        ...houseRulesColumns(s.houseRules),
        ...locationColumns(s.location),
        s.bookingWindow.minNoticeDays,
        s.bookingWindow.maxAdvanceDays,
        JSON.stringify(s.arrivalDays.checkInDays),
        JSON.stringify(s.arrivalDays.checkOutDays),
        s.organisationId,
        s.suspendedBy,
        s.verifiedAt,
        s.registrationNumber,
        s.country,
        s.defaultLanguage,
        s.description,
        s.currency,
        s.verificationRequestedAt,
        s.verificationRefusal?.reason ?? null,
        s.verificationRefusal?.at ?? null,
        s.unlisted ? 1 : 0,
        s.visibility,
        s.rooms.bedrooms,
        s.rooms.beds,
        s.rooms.bathrooms,
        s.houseRulesDeclared ? 1 : 0,
        s.timeZone,
        s.timeZoneBy,
        s.arrivalInstructions,
        s.localTips ?? null,
        s.freeMaxNights ?? null,
        s.freeCardRequired ?? false,
        ...venueColumns(s.eventVenue ?? null),
        1,
      );
      await this.saveProposedSettings(s.id, s.proposedSettings);
      await this.savePhotoUploadLink(s.id, s.photoUploadLink ?? null);
      await this.saveTranslations(s.id, s.translations);
      await this.saveVerificationDocuments(s.id, s.verificationDocuments);
      await this.savePhotos(s.id, s.photos);
      await this.writeChanges(s.id, listing.changes());
      return Result.ok();
    }

    const changes = await this.database.run(
      'UPDATE listings SET title = ?, city = ?, capacity = ?, nightly_price = ?, cleaning_fee = ?, cancellation_policy = ?, status = ?, first_published_at = ?, min_nights = ?, max_nights = ?, tourist_tax = ?, booking_mode = ?, amenities_json = ?, settings_json = ?, pets = ?, smoking = ?, events = ?, check_in_from = ?, check_out_before = ?, latitude = ?, longitude = ?, postal_code = ?, min_notice_days = ?, max_advance_days = ?, check_in_days_json = ?, check_out_days_json = ?, organisation_id = ?, suspended_by = ?, verified_at = ?, registration_number = ?, country = ?, default_language = ?, description = ?, currency = ?, verification_requested_at = ?, verification_refusal_reason = ?, verification_refused_at = ?, unlisted = ?, visibility = ?, bedrooms = ?, beds = ?, bathrooms = ?, house_rules_declared = ?, time_zone = ?, time_zone_by = ?, arrival_instructions = ?, local_tips = ?, free_max_nights = ?, free_card_required = ?, venue_attendees = ?, venue_sleeps = ?, venue_event_types_json = ?, venue_deposit = ?, version = ? WHERE id = ? AND version = ?',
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
      JSON.stringify(s.settings),
      ...houseRulesColumns(s.houseRules),
      ...locationColumns(s.location),
      s.bookingWindow.minNoticeDays,
      s.bookingWindow.maxAdvanceDays,
      JSON.stringify(s.arrivalDays.checkInDays),
      JSON.stringify(s.arrivalDays.checkOutDays),
      s.organisationId,
      s.suspendedBy,
      s.verifiedAt,
      s.registrationNumber,
      s.country,
      s.defaultLanguage,
      s.description,
      s.currency,
      s.verificationRequestedAt,
      s.verificationRefusal?.reason ?? null,
      s.verificationRefusal?.at ?? null,
      s.unlisted ? 1 : 0,
      s.visibility,
      s.rooms.bedrooms,
      s.rooms.beds,
      s.rooms.bathrooms,
      s.houseRulesDeclared ? 1 : 0,
      s.timeZone,
      s.timeZoneBy,
      s.arrivalInstructions,
      s.localTips ?? null,
      s.freeMaxNights ?? null,
      s.freeCardRequired ?? false,
      ...venueColumns(s.eventVenue ?? null),
      listing.version + 1,
      s.id,
      listing.version,
    );

    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Listings', 'The listing changed since it was read', { id: s.id }),
      );
    }
    await this.saveProposedSettings(s.id, s.proposedSettings);
    await this.savePhotoUploadLink(s.id, s.photoUploadLink ?? null);
    await this.saveTranslations(s.id, s.translations);
    await this.saveVerificationDocuments(s.id, s.verificationDocuments);
    await this.savePhotos(s.id, s.photos);
    await this.writeChanges(s.id, listing.changes());
    return Result.ok();
  }

  /** The changes made since the listing was read, stored with it in the same transaction, at the one clock's time (ADR 167). */
  private async writeChanges(listingId: string, changes: ListingChange[]): Promise<void> {
    if (changes.length === 0) return;
    const at = this.clock().toISOString();
    for (const change of changes) {
      await this.database.run(
        'INSERT INTO listing_history (listing_id, fact, by_account, details_json, at) VALUES (?, ?, ?, ?, ?)',
        listingId,
        change.fact,
        change.by,
        JSON.stringify(change.details),
        at,
      );
    }
  }

  /**
   * The listing's upload link (ADR 130), kept beside its row; every link ever opened is kept with the listing it was opened for, so
   * that a send through a closed or replaced one is told so rather than not found.
   */
  private async savePhotoUploadLink(listingId: string, link: ListingSnapshot['photoUploadLink']): Promise<void> {
    await this.database.run(
      'UPDATE listings SET photo_upload_link_json = ? WHERE id = ?',
      link ? JSON.stringify(link) : null,
      listingId,
    );
    if (link) {
      await this.database.run(
        'INSERT INTO photo_upload_links (secret, listing_id) VALUES (?, ?) ON CONFLICT (secret) DO NOTHING',
        link.secret,
        listingId,
      );
    }
  }

  /** The settings a listing proposes (ADR 124), kept beside its row, in the same transaction as the rest of it. */
  private async saveProposedSettings(listingId: string, proposed: ListingSnapshot['proposedSettings']): Promise<void> {
    await this.database.run(
      'UPDATE listings SET proposed_settings_json = ? WHERE id = ?',
      JSON.stringify(proposed),
      listingId,
    );
  }

  /**
   * The verification documents are replaced as a whole, as the translations are: the listing's are the ones the aggregate holds, so a
   * decision that discarded them leaves no row. Their bytes are the file store's, deleted by the handler in the same transaction.
   */
  private async saveVerificationDocuments(
    listingId: string,
    documents: ListingSnapshot['verificationDocuments'],
  ): Promise<void> {
    await this.database.run('DELETE FROM listing_verification_documents WHERE listing_id = ?', listingId);
    for (const document of documents) {
      await this.database.run(
        'INSERT INTO listing_verification_documents (id, listing_id, kind, name, type, size, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        document.id,
        listingId,
        document.kind,
        document.name,
        document.type,
        document.size,
        document.sentAt,
      );
    }
  }

  /**
   * The photos are replaced as a whole, as the translations are, in the order the aggregate holds them: the rows' sequence is the
   * host's order, and a read in sequence gives the cover first (feature listing-photos). Their bytes are the object store's.
   */
  private async savePhotos(listingId: string, photos: ListingSnapshot['photos']): Promise<void> {
    await this.database.run('DELETE FROM listing_photos WHERE listing_id = ?', listingId);
    for (const photo of photos) {
      await this.database.run(
        'INSERT INTO listing_photos (id, listing_id, key, url, type, size, added_at, source, sha256) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        photo.id,
        listingId,
        photo.key,
        photo.url,
        photo.type,
        photo.size,
        photo.addedAt,
        photo.source ?? null,
        photo.sha256 ?? null,
      );
    }
  }

  /** The translations are replaced as a whole: the listing's are the ones the aggregate holds, and a save stores exactly those. */
  private async saveTranslations(listingId: string, translations: ListingSnapshot['translations']): Promise<void> {
    await this.database.run('DELETE FROM listing_translations WHERE listing_id = ?', listingId);
    for (const translation of translations) {
      await this.database.run(
        'INSERT INTO listing_translations (listing_id, language, title, description) VALUES (?, ?, ?, ?)',
        listingId,
        translation.language,
        translation.title,
        translation.description,
      );
    }
  }
}

function toSnapshot(
  row: Row,
  translations: TranslationRow[],
  documents: DocumentRow[],
  photos: PhotoRow[],
): ListingSnapshot {
  return {
    id: row.id,
    hostId: row.host_id,
    title: row.title,
    city: row.city,
    country: row.country,
    capacity: row.capacity,
    nightlyPrice: row.nightly_price,
    cleaningFee: row.cleaning_fee,
    cancellationPolicy: row.cancellation_policy,
    status: row.status,
    suspendedBy: row.suspended_by,
    firstPublishedAt: row.first_published_at,
    minNights: row.min_nights,
    maxNights: row.max_nights,
    touristTax: row.tourist_tax,
    bookingMode: row.booking_mode,
    amenities: JSON.parse(row.amenities_json) as string[],
    settings: JSON.parse(row.settings_json) as string[],
    proposedSettings: JSON.parse(row.proposed_settings_json) as ListingSnapshot['proposedSettings'],
    photoUploadLink: row.photo_upload_link_json
      ? (JSON.parse(row.photo_upload_link_json) as ListingSnapshot['photoUploadLink'])
      : null,
    houseRules: {
      pets: row.pets === 1,
      smoking: row.smoking === 1,
      events: row.events === 1,
      checkInFrom: row.check_in_from,
      checkOutBefore: row.check_out_before,
    },
    location:
      row.latitude === null || row.longitude === null
        ? null
        : { latitude: row.latitude, longitude: row.longitude, postalCode: row.postal_code ?? null },
    bookingWindow: { minNoticeDays: row.min_notice_days, maxAdvanceDays: row.max_advance_days },
    arrivalDays: {
      checkInDays: JSON.parse(row.check_in_days_json) as string[],
      checkOutDays: JSON.parse(row.check_out_days_json) as string[],
    },
    organisationId: row.organisation_id,
    verifiedAt: row.verified_at,
    verificationDocuments: documents.map(each => ({
      id: each.id,
      kind: each.kind,
      name: each.name,
      type: each.type,
      size: each.size,
      sentAt: each.sent_at,
    })),
    verificationRequestedAt: row.verification_requested_at,
    verificationRefusal:
      row.verification_refusal_reason === null || row.verification_refused_at === null
        ? null
        : { reason: row.verification_refusal_reason, at: row.verification_refused_at },
    registrationNumber: row.registration_number,
    photos: photos.map(each => ({
      id: each.id,
      key: each.key,
      url: each.url,
      type: each.type,
      size: each.size,
      addedAt: each.added_at,
      ...(each.source !== null && { source: each.source }),
      ...(each.sha256 !== null && { sha256: each.sha256 }),
    })),
    defaultLanguage: row.default_language,
    currency: row.currency,
    unlisted: row.unlisted === 1,
    visibility: row.visibility,
    rooms: { bedrooms: row.bedrooms, beds: row.beds, bathrooms: row.bathrooms },
    houseRulesDeclared: row.house_rules_declared === 1,
    timeZone: row.time_zone,
    // A zone set before its source was kept was set by the host side.
    timeZoneBy: row.time_zone === null ? null : row.time_zone_by === 'location' ? 'location' : 'host',
    arrivalInstructions: row.arrival_instructions,
    localTips: row.local_tips ?? null,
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
    description: row.description,
    translations: translations.map(each => ({
      language: each.language,
      title: each.title,
      description: each.description,
    })),
    version: row.version,
  };
}

/** The place as the two columns that keep it: both `NULL` until the host places the listing. */
function locationColumns(location: ListingSnapshot['location']): [number | null, number | null, string | null] {
  return location ? [location.latitude, location.longitude, location.postalCode ?? null] : [null, null, null];
}

/** The house rules as the five columns that keep them, flags as 0 or 1. */
function houseRulesColumns(rules: ListingSnapshot['houseRules']): [number, number, number, string, string] {
  return [rules.pets ? 1 : 0, rules.smoking ? 1 : 0, rules.events ? 1 : 0, rules.checkInFrom, rules.checkOutBefore];
}

/** The columns of an event venue, in the order the statements name them: all null for a listing that is not one (the event-venues storm). */
function venueColumns(
  venue: { attendees: number; sleeps: number; eventTypes: string[]; deposit: number } | null,
): [number | null, number | null, string | null, number | null] {
  if (!venue) return [null, null, null, null];
  return [venue.attendees, venue.sleeps, JSON.stringify(venue.eventTypes), venue.deposit];
}
