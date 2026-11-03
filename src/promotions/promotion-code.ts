import { MAX_DISCOUNT_PERCENT } from '../listings/discounts';
import { isRecord, Problem } from '../listings/listing-description';

/** The fewest and the most letters and digits a promotion code has. */
export const MIN_CODE_LENGTH = 4;
export const MAX_CODE_LENGTH = 20;

const CODE_PATTERN = new RegExp(`^[A-Za-z0-9]{${MIN_CODE_LENGTH},${MAX_CODE_LENGTH}}$`);

/**
 * A promotion code a host gives on a listing: its code, in capitals, the percentage of the nights it takes off, and the
 * number of bookings it may still be used for.
 */
export interface PromotionCodeDescription {
  readonly code: string;
  readonly percent: number;
  readonly uses: number;
}

/** A promotion code of a listing as it stands, with the uses it has left. */
export interface PromotionCode extends PromotionCodeDescription {
  readonly id: string;
  readonly usesLeft: number;
}

/** A discount a traveller's code gives a stay: the code in capitals, and its percentage of the nights. */
export interface Promotion {
  readonly code: string;
  readonly percent: number;
}

/** A code is case-insensitive: it is kept, and compared, in capitals. */
export function normaliseCode(code: string): string {
  return code.toUpperCase();
}

/**
 * Reads a promotion code from a request body: all three values at once. A value of the wrong JSON type is a 400; a code
 * that is not 4 to 20 letters and digits, a percentage that is not a whole number from 1 to `MAX_DISCOUNT_PERCENT`, or a
 * number of uses that is not a whole number from 1 is a 422.
 */
export function describePromotionCode(body: unknown): PromotionCodeDescription | Problem {
  if (!isRecord(body)) {
    return { status: 400, error: 'the body must be a JSON object' };
  }
  const { code, percent, uses } = body;
  if (typeof code !== 'string' || typeof percent !== 'number' || typeof uses !== 'number') {
    return { status: 400, error: 'code must be a string, and percent and uses numbers' };
  }
  if (!CODE_PATTERN.test(code)) {
    return {
      status: 422,
      error: `code must be ${MIN_CODE_LENGTH} to ${MAX_CODE_LENGTH} letters and digits`,
    };
  }
  if (!Number.isInteger(percent) || percent < 1 || percent > MAX_DISCOUNT_PERCENT) {
    return {
      status: 422,
      error: `percent must be a whole percentage from 1 to ${MAX_DISCOUNT_PERCENT}`,
    };
  }
  if (!Number.isInteger(uses) || uses < 1) {
    return { status: 422, error: 'uses must be a whole number, at least 1' };
  }
  return { code: normaliseCode(code), percent, uses };
}
