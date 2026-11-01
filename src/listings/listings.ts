import { v4 as uuid } from 'uuid';
import { findAccount } from '../accounts/accounts';
import { cityKey, Database } from '../database';
import { conflict, forbidden, notFound, unprocessable } from '../http';

export const CANCELLATION_POLICIES = ['flexible', 'moderate', 'strict'] as const;
export type CancellationPolicy = (typeof CANCELLATION_POLICIES)[number];

export const STATUSES = ['draft', 'published', 'suspended', 'archived'] as const;
export type ListingStatus = (typeof STATUSES)[number];

/** `instant`: a booking is confirmed at once; `request`: the host accepts or declines it first. */
export const BOOKING_MODES = ['instant', 'request'] as const;
export type BookingMode = (typeof BOOKING_MODES)[number];

/** What the host describes, and replaces as a whole. */
export interface ListingDescription {
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: string;
}

export interface Listing extends ListingDescription {
  id: string;
  hostId: string;
  cancellationPolicy: CancellationPolicy;
  status: ListingStatus;
  /** The shortest and the longest stay the listing takes, in nights. */
  minNights: number;
  maxNights: number;
  /** The city's tourist tax, per guest and per night, in cents. */
  touristTax: number;
  bookingMode: BookingMode;
}

export const MAX_TITLE_LENGTH = 100;
export const MIN_CAPACITY = 1;
export const MAX_CAPACITY = 16;
export const MIN_NIGHTLY_PRICE = 100;

/** Checks a description, refusing the first invalid field with a 422. */
function validDescription(input: ListingDescription): ListingDescription & { cancellationPolicy: CancellationPolicy } {
  const titleLength = [...input.title].length;
  if (titleLength < 1 || titleLength > MAX_TITLE_LENGTH || input.title.trim() === '') {
    throw unprocessable(`title must have 1 to ${MAX_TITLE_LENGTH} characters, not only spaces`);
  }
  if (input.city.trim() === '') throw unprocessable('city must not be blank');
  if (!Number.isInteger(input.capacity) || input.capacity < MIN_CAPACITY || input.capacity > MAX_CAPACITY) {
    throw unprocessable(`capacity must be a whole number from ${MIN_CAPACITY} to ${MAX_CAPACITY}`);
  }
  if (!Number.isSafeInteger(input.nightlyPrice) || input.nightlyPrice < MIN_NIGHTLY_PRICE) {
    throw unprocessable(`nightlyPrice must be a whole number of cents, at least ${MIN_NIGHTLY_PRICE}`);
  }
  if (!Number.isSafeInteger(input.cleaningFee) || input.cleaningFee < 0) {
    throw unprocessable('cleaningFee must be a whole number of cents, 0 or more');
  }
  if (!(CANCELLATION_POLICIES as readonly string[]).includes(input.cancellationPolicy)) {
    throw unprocessable(`cancellationPolicy must be one of ${CANCELLATION_POLICIES.join(', ')}`);
  }
  return { ...input, cancellationPolicy: input.cancellationPolicy as CancellationPolicy };
}

export interface ListingRow {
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
}

export const LISTING_COLUMNS =
  'id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy, status, min_nights, max_nights, tourist_tax, booking_mode';

export const toListing = (row: ListingRow): Listing => ({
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
});

function loadListing(db: Database, id: string): Listing | undefined {
  const row = db.prepare(`SELECT ${LISTING_COLUMNS} FROM listings WHERE id = ?`).get(id) as ListingRow | undefined;
  return row && toListing(row);
}

const visibleTo = (listing: Listing, viewerId: string | undefined) =>
  listing.status === 'published' || listing.hostId === viewerId;

/** The listing as the viewer may see it: a listing they may not see does not exist (404). */
export function findListing(db: Database, id: string, viewerId: string | undefined): Listing {
  const listing = loadListing(db, id);
  if (!listing || !visibleTo(listing, viewerId)) throw notFound();
  return listing;
}

/** The listing, if the account is its host; 404 if they may not see it, 403 if they see it but do not own it. */
export function ownListing(db: Database, id: string, accountId: string): Listing {
  const listing = findListing(db, id, accountId);
  if (listing.hostId !== accountId) throw forbidden('only its host changes a listing');
  return listing;
}

export function createListing(db: Database, hostId: string, input: ListingDescription): string {
  if (!findAccount(db, hostId).roles.includes('host')) throw forbidden('only a host creates listings');
  const description = validDescription(input);
  const id = uuid();
  db.prepare(
    `INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy,
       status, created_at, city_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)`,
  ).run(
    id,
    hostId,
    description.title,
    description.city,
    description.capacity,
    description.nightlyPrice,
    description.cleaningFee,
    description.cancellationPolicy,
    new Date().toISOString(),
    cityKey(description.city),
  );
  return id;
}

export function describeListing(db: Database, id: string, accountId: string, input: ListingDescription): void {
  const listing = ownListing(db, id, accountId);
  if (listing.status === 'archived') throw conflict('an archived listing changes no more');
  const description = validDescription(input);
  db.prepare(
    `UPDATE listings SET title = ?, city = ?, capacity = ?, nightly_price = ?, cleaning_fee = ?,
       cancellation_policy = ?, city_key = ? WHERE id = ?`,
  ).run(
    description.title,
    description.city,
    description.capacity,
    description.nightlyPrice,
    description.cleaningFee,
    description.cancellationPolicy,
    cityKey(description.city),
    id,
  );
}

/** The life of a listing: for each move, the states it may be made from. */
const TRANSITIONS = {
  publish: { from: ['draft', 'suspended'], to: 'published' },
  suspend: { from: ['published'], to: 'suspended' },
  archive: { from: ['draft', 'published', 'suspended'], to: 'archived' },
} as const satisfies Record<string, { from: readonly ListingStatus[]; to: ListingStatus }>;

export type ListingMove = keyof typeof TRANSITIONS;

export function moveListing(db: Database, id: string, accountId: string, move: ListingMove): void {
  const listing = ownListing(db, id, accountId);
  const { from, to } = TRANSITIONS[move];
  if (!(from as readonly ListingStatus[]).includes(listing.status)) {
    throw conflict(`a listing that is ${listing.status} cannot be made ${to}`);
  }
  // The first publication fixes the listing's place among those published, for search's order.
  db.prepare(
    `UPDATE listings SET status = ?,
       published_seq = CASE WHEN ? = 'published' AND published_seq IS NULL
         THEN (SELECT COALESCE(MAX(published_seq), 0) + 1 FROM listings) ELSE published_seq END
     WHERE id = ? AND status = ?`,
  ).run(to, to, id, listing.status);
}

/** The host's own listings, whatever their state, the most recently created first. */
export function listingsOf(db: Database, hostId: string): Listing[] {
  const rows = db
    .prepare(`SELECT ${LISTING_COLUMNS} FROM listings WHERE host_id = ? ORDER BY seq DESC`)
    .all(hostId) as unknown as ListingRow[];
  return rows.map(toListing);
}
