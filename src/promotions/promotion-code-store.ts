import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import type { PromotionCode, PromotionCodeDescription } from './promotion-code';

interface PromotionCodeRow {
  id: string;
  code: string;
  percent: number;
  uses: number;
  used: number;
}

/** The columns of a promotion code, with the number of bookings that have used it, whatever their status. */
const SELECT_CODES = `SELECT c.id, c.code, c.percent, c.uses,
    (SELECT COUNT(*) FROM bookings b WHERE b.promotion_code_id = c.id) AS used
  FROM promotion_codes c`;

function toPromotionCode(row: PromotionCodeRow): PromotionCode {
  return { id: row.id, code: row.code, percent: row.percent, uses: row.uses, usesLeft: row.uses - row.used };
}

/**
 * Reads and writes the promotion codes of listings in the database. A code is written once and never changed or removed;
 * the uses it has left are the uses no booking took, a booking keeping its use whatever its status.
 */
export class PromotionCodeStore {
  constructor(private readonly db: Database) {}

  /**
   * Keeps a code on the listing `listingId`, and returns its id. A code the listing already has throws a unique violation,
   * and then nothing is kept.
   */
  async create(listingId: string, description: PromotionCodeDescription): Promise<string> {
    const id = randomUUID();
    await this.db.run(
      `INSERT INTO promotion_codes (id, listing_id, code, percent, uses, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, listingId, description.code, description.percent, description.uses, new Date().toISOString()],
    );
    return id;
  }

  /** The codes of a listing, in the order they were created. */
  async listOf(listingId: string): Promise<PromotionCode[]> {
    const rows = await this.db.all<PromotionCodeRow>(`${SELECT_CODES} WHERE c.listing_id = $1 ORDER BY c.seq`, [
      listingId,
    ]);
    return rows.map(toPromotionCode);
  }

  /** The code `code`, in capitals, of a listing, or undefined when the listing has none by that code. */
  async findByCode(listingId: string, code: string): Promise<PromotionCode | undefined> {
    const row = await this.db.get<PromotionCodeRow>(`${SELECT_CODES} WHERE c.listing_id = $1 AND c.code = $2`, [
      listingId,
      code,
    ]);
    return row && toPromotionCode(row);
  }

  /** The code the booking `bookingId` was made with, or undefined when it was made with none. */
  async appliedTo(bookingId: string): Promise<PromotionCode | undefined> {
    const row = await this.db.get<PromotionCodeRow>(
      `${SELECT_CODES} JOIN bookings k ON k.promotion_code_id = c.id WHERE k.id = $1`,
      [bookingId],
    );
    return row && toPromotionCode(row);
  }
}
