import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Account } from '../accounts/accounts';
import { requireNumber, requireObject, requireString } from '../fields';
import { HttpError } from '../http';

export const CANCELLATION_POLICIES = ['flexible', 'moderate', 'strict'] as const;
export type CancellationPolicy = (typeof CANCELLATION_POLICIES)[number];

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
  };
}

function now(): string {
  return new Date().toISOString();
}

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
   * The listing as `viewer` may see it, or `undefined` when it does not exist to them. Anyone sees a
   * published listing; a listing in any other state is seen by its host only.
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

  /** Replaces every field of the description. Only its host may, and not once it is archived. */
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

  /** The host's own listings, whatever their state, the most recently created first. */
  listMine(actor: Account): Listing[] {
    if (!actor.roles.includes('host')) {
      throw new HttpError(403, 'only a host has listings');
    }
    const rows = this.database
      .prepare('SELECT * FROM listings WHERE host_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(actor.id) as unknown as ListingRow[];
    return rows.map(toListing);
  }

  private move(actor: Account, id: string, action: string, from: readonly ListingStatus[], to: ListingStatus): Listing {
    const listing = this.forChange(id, actor);
    if (!from.includes(listing.status)) {
      throw new HttpError(409, `cannot ${action}: the listing is ${listing.status}`);
    }
    this.database.prepare('UPDATE listings SET status = ? WHERE id = ?').run(to, id);
    return this.find(id)!;
  }

  /**
   * The listing a change is made to. A listing the caller cannot see is `404`, as if it did not exist;
   * one they can see but are not the host of is `403`.
   */
  private forChange(id: string, actor: Account): Listing {
    const listing = this.findVisible(id, actor);
    if (listing === undefined) {
      throw new HttpError(404, 'no such listing');
    }
    if (listing.hostId !== actor.id) {
      throw new HttpError(403, 'only its host can change a listing');
    }
    return listing;
  }

  private find(id: string): Listing | undefined {
    const row = this.database.prepare('SELECT * FROM listings WHERE id = ?').get(id) as unknown as
      ListingRow | undefined;
    return row === undefined ? undefined : toListing(row);
  }
}
