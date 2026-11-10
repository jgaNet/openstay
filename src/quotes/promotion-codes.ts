import { clockIso } from '../clock';
import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import { Refusal } from '../errors';
import { Listings } from '../listings/listings';
import { inTransaction } from '../transactions';

/** The shortest and the longest code a host gives, in letters and digits. */
export const MIN_CODE_LENGTH = 4;
export const MAX_CODE_LENGTH = 20;
const MIN_PERCENT = 1;
const MAX_PERCENT = 50;

/** A promotion code as its host reads it: its percentage, its uses, and the uses not yet made. */
export interface PromotionCodeView {
  id: string;
  code: string;
  percent: number;
  uses: number;
  usesLeft: number;
}

/** A code a quote gives a discount with: its capitals and its percentage. */
export interface PromotionDiscount {
  code: string;
  percent: number;
}

interface Row {
  id: string;
  code: string;
  percent: number;
  uses: number;
  used: number;
}

/**
 * Checks a code as a host gives it: 4 to 20 letters and digits, which are case-insensitive, so it is kept in capitals. Returns
 * it in capitals. Refused (422) otherwise.
 */
export function checkPromotionCode(code: string): string {
  if (!new RegExp(`^[A-Za-z0-9]{${MIN_CODE_LENGTH},${MAX_CODE_LENGTH}}$`).test(code)) {
    throw new Refusal(422, `a code is from ${MIN_CODE_LENGTH} to ${MAX_CODE_LENGTH} letters and digits`);
  }
  return code.toUpperCase();
}

/** Checks the percentage of a code: a whole percentage from 1 to 50. Returns it. Refused (422) otherwise. */
function checkCodePercent(percent: number): number {
  if (!Number.isSafeInteger(percent) || percent < MIN_PERCENT || percent > MAX_PERCENT) {
    throw new Refusal(422, `a code's discount is a whole percentage from ${MIN_PERCENT} to ${MAX_PERCENT}`);
  }
  return percent;
}

/** Checks the uses of a code: a whole number, at least 1. Returns it. Refused (422) otherwise. */
function checkCodeUses(uses: number): number {
  if (!Number.isSafeInteger(uses) || uses < 1) {
    throw new Refusal(422, 'a code has 1 use or more');
  }
  return uses;
}

/**
 * The discount a quote asking with `code` on a listing gets from it, read as the quote is made. Refused when the listing has
 * no such code (422), or the code has no use left (409). Used by `Quotes.create`, which applies it only when it is the largest.
 */
export async function promotionOf(database: Database, listingId: string, code: string): Promise<PromotionDiscount> {
  const row = (await database
    .prepare('SELECT code, percent, uses, used FROM promotion_codes WHERE listing_id = ? AND code = ?')
    .get(listingId, code.toUpperCase())) as unknown as Row | undefined;
  if (row === undefined) {
    throw new Refusal(422, 'there is no such code on the listing');
  }
  if (row.used >= row.uses) {
    throw new Refusal(409, 'the code has no uses left');
  }
  return { code: row.code, percent: row.percent };
}

/**
 * Takes one use of a code on a listing, for a booking made from a quote that applied it. A code with no use left is refused
 * (409). The use is taken in one conditional update, so two bookings that take the last use cannot both have it.
 */
export async function useUpPromotionCode(database: Database, listingId: string, code: string): Promise<void> {
  const { changes } = await database
    .prepare('UPDATE promotion_codes SET used = used + 1 WHERE listing_id = ? AND code = ? AND used < uses')
    .run(listingId, code);
  if (changes === 0) {
    throw new Refusal(409, 'the code has no uses left');
  }
}

/**
 * The promotion codes the hosts of listings give. A code belongs to one listing: the same code may be given on two listings.
 * A code's uses are taken by the bookings made from quotes that applied it, and a cancelled booking does not give one back.
 */
export class PromotionCodes {
  constructor(
    private readonly database: Database,
    private readonly listings: Listings,
  ) {}

  /**
   * Gives a code on a listing the account may change: the host, or a manager of its organisation. Answers its id. Refused
   * when the code, its percentage or its uses are not as they should be (422), the listing is archived (409), or the
   * listing already has the code, in any capitals (409). The account must see the listing (a 404 otherwise) and may change
   * it (a 403 otherwise).
   */
  async create(
    accountId: string,
    listingId: string,
    input: { code: string; percent: number; uses: number },
  ): Promise<string> {
    return inTransaction(this.database, async () => {
      await this.listings.changeableBy(listingId, accountId);
      const code = checkPromotionCode(input.code);
      const percent = checkCodePercent(input.percent);
      const uses = checkCodeUses(input.uses);
      const taken = await this.database
        .prepare('SELECT 1 AS found FROM promotion_codes WHERE listing_id = ? AND code = ?')
        .get(listingId, code);
      if (taken !== undefined) {
        throw new Refusal(409, 'the listing already has this code');
      }
      const id = randomUUID();
      await this.database
        .prepare(
          'INSERT INTO promotion_codes (id, listing_id, code, percent, uses, used, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
        )
        .run(id, listingId, code, percent, uses, clockIso());
      return id;
    });
  }

  /**
   * The codes of a listing, in the order they were given, each with the uses left. Only the host of the listing, or a manager of
   * its organisation, reads them: a viewer of the organisation is refused (403), and so is anyone else who sees the listing.
   */
  async list(accountId: string, listingId: string): Promise<PromotionCodeView[]> {
    await this.listings.managedBy(listingId, accountId);
    const rows = await this.database
      .prepare('SELECT id, code, percent, uses, used FROM promotion_codes WHERE listing_id = ? ORDER BY seq')
      .all<Row>(listingId);
    return rows.map(row => ({
      id: row.id,
      code: row.code,
      percent: row.percent,
      uses: row.uses,
      usesLeft: row.uses - row.used,
    }));
  }
}
