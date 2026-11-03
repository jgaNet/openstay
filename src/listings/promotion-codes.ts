import { randomUUID } from 'node:crypto';
import type { Account } from '../accounts/accounts';
import { Database, inWriteTransaction } from '../database';
import { accessToListing } from '../organisations/access';
import { requireNumber, requireObject, requireString } from '../fields';
import { HttpError } from '../http';
import type { Listing, Listings } from './listings';
import { MAX_DISCOUNT_PERCENT } from './discounts';

const MIN_CODE_LENGTH = 4;
const MAX_CODE_LENGTH = 20;
/** The most uses a code may have: the largest number the database keeps. */
const MAX_USES = 2147483647;

/** The shape a promotion code must have, letters and digits only, before it is kept in capitals. */
const CODE_SHAPE = new RegExp(`^[A-Za-z0-9]{${MIN_CODE_LENGTH},${MAX_CODE_LENGTH}}$`);

/** A promotion code as the host sees it: its percentage, its uses, and the uses it has left. */
export interface PromotionCode {
  id: string;
  code: string;
  percent: number;
  uses: number;
  usesLeft: number;
}

/**
 * Checks a code as it is written: trimmed, 4 to 20 letters and digits, and kept in capitals. Not a string is `400`; a
 * string that is not a code is `422`.
 */
export function codeOf(value: string): string {
  const trimmed = value.trim();
  if (!CODE_SHAPE.test(trimmed)) {
    throw new HttpError(422, `code must have ${MIN_CODE_LENGTH} to ${MAX_CODE_LENGTH} letters and digits`);
  }
  return trimmed.toUpperCase();
}

/**
 * The promotion code a host creates: `code`, `percent` and `uses` in the body. A missing or mistyped field is `400`;
 * a value not allowed is `422`. `percent` is a whole percentage from 1 to `MAX_DISCOUNT_PERCENT`, and `uses` a whole
 * number, 1 or more.
 */
export function parsePromotionCode(body: unknown): { code: string; percent: number; uses: number } {
  const fields = requireObject(body);
  const code = codeOf(requireString(fields, 'code'));
  const percent = requireNumber(fields, 'percent');
  const uses = requireNumber(fields, 'uses');
  if (!Number.isInteger(percent) || percent < 1 || percent > MAX_DISCOUNT_PERCENT) {
    throw new HttpError(422, `percent must be a whole percentage from 1 to ${MAX_DISCOUNT_PERCENT}`);
  }
  if (!Number.isInteger(uses) || uses < 1 || uses > MAX_USES) {
    throw new HttpError(422, 'uses must be a whole number of uses, 1 or more');
  }
  return { code, percent, uses };
}

/**
 * The code a quote is asked with, in capitals, or `undefined` when none is given. `null` is no code. A code that is not
 * a string is `400`; a string that is not a code is `422`.
 */
export function codeGivenTo(value: unknown): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new HttpError(400, 'code must be a string');
  }
  return codeOf(value);
}

/**
 * The discount a quote gives for a code on a listing: its percentage, as the quote's discounts take it. An unknown code
 * is `422`; a code with no use left is `409`.
 */
export async function discountForCode(
  database: Database,
  listingId: string,
  code: string,
): Promise<{ code: string; percent: number }> {
  const row = await database.get<{ percent: number; uses_left: number }>(
    'SELECT percent, uses_left FROM promotion_codes WHERE listing_id = ? AND code = ?',
    [listingId, code],
  );
  if (row === undefined) {
    throw new HttpError(422, 'no such promotion code on this listing');
  }
  if (row.uses_left < 1) {
    throw new HttpError(409, 'the promotion code has no uses left');
  }
  return { code, percent: row.percent };
}

/**
 * Uses one of a listing's promotion codes, for a booking made from a quote that gave it. A code with no use left is
 * `409`. The check and the count are one statement, so the last use is taken by one booking only.
 */
export async function useOfPromotionCode(database: Database, listingId: string, code: string): Promise<void> {
  const { changes } = await database.run(
    'UPDATE promotion_codes SET uses_left = uses_left - 1 WHERE listing_id = ? AND code = ? AND uses_left > 0',
    [listingId, code],
  );
  if (changes === 0) {
    throw new HttpError(409, 'the promotion code has no uses left');
  }
}

/** The promotion codes of a listing. Only its host or a manager of its organisation may create or list them. */
export class PromotionCodes {
  constructor(
    private readonly database: Database,
    private readonly listings: Listings,
  ) {}

  /**
   * Creates a promotion code on a listing and returns its id. A listing the account cannot see is `404`; one it can see
   * but may not manage (a viewer, or anyone else) is `403`. A code the listing already has, in any case, is `409`, and so
   * is a code on an archived listing.
   */
  async create(actor: Account, listingId: string, body: unknown): Promise<string> {
    const listing = await this.managed(actor, listingId);
    const { code, percent, uses } = parsePromotionCode(body);
    return inWriteTransaction(this.database, async () => {
      if (listing.status === 'archived') {
        throw new HttpError(409, 'cannot change its promotion codes: the listing is archived');
      }
      const taken = await this.database.get('SELECT 1 FROM promotion_codes WHERE listing_id = ? AND code = ?', [
        listingId,
        code,
      ]);
      if (taken !== undefined) {
        throw new HttpError(409, 'the listing already has this promotion code');
      }
      const id = randomUUID();
      await this.database.run(
        `INSERT INTO promotion_codes (id, listing_id, code, percent, uses, uses_left, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, listingId, code, percent, uses, uses, new Date().toISOString()],
      );
      return id;
    });
  }

  /** The promotion codes of a listing in the order they were created. Only its host or a manager may read them. */
  async list(actor: Account, listingId: string): Promise<PromotionCode[]> {
    await this.managed(actor, listingId);
    const rows = await this.database.all<{
      id: string;
      code: string;
      percent: number;
      uses: number;
      uses_left: number;
    }>('SELECT id, code, percent, uses, uses_left FROM promotion_codes WHERE listing_id = ? ORDER BY seq', [listingId]);
    return rows.map(row => ({
      id: row.id,
      code: row.code,
      percent: row.percent,
      uses: row.uses,
      usesLeft: row.uses_left,
    }));
  }

  /** The listing, when `actor` is its host or a manager of its organisation. Otherwise `404` or `403`. */
  private async managed(actor: Account, listingId: string): Promise<Listing> {
    const listing = await this.listings.findReadable(listingId, actor);
    if (listing === undefined) {
      throw new HttpError(404, 'no such listing');
    }
    const access = await accessToListing(this.database, listingId, actor.id);
    if (access === 'host' || access === 'manager') {
      return listing;
    }
    throw new HttpError(403, 'only its host or a manager can manage its promotion codes');
  }
}
