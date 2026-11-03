import { requireNumber, requireObject } from '../fields';
import { HttpError } from '../http';

/** The most guests a listing may include its price for. */
export const MAX_FROM_GUESTS = 20;

/**
 * The fee for guests above the ones a listing's price includes: `fromGuests` is how many its price includes, 1 to
 * `MAX_FROM_GUESTS`, and `perGuestPerNight` is the fee per guest above it and per night, in cents, 0 or more.
 */
export interface ExtraGuests {
  fromGuests: number;
  perGuestPerNight: number;
}

/**
 * The extra-guest fee a host sets: `fromGuests` and `perGuestPerNight` in the body. A missing or mistyped field is `400`;
 * a value not allowed is `422`.
 */
export function parseExtraGuests(body: unknown): ExtraGuests {
  const fields = requireObject(body);
  const fromGuests = requireNumber(fields, 'fromGuests');
  const perGuestPerNight = requireNumber(fields, 'perGuestPerNight');
  if (!Number.isInteger(fromGuests) || fromGuests < 1 || fromGuests > MAX_FROM_GUESTS) {
    throw new HttpError(422, `fromGuests must be a whole number from 1 to ${MAX_FROM_GUESTS}`);
  }
  if (!Number.isInteger(perGuestPerNight) || perGuestPerNight < 0) {
    throw new HttpError(422, 'perGuestPerNight must be a whole number of cents, 0 or more');
  }
  return { fromGuests, perGuestPerNight };
}

/**
 * The line a stay for `guests` guests and `nights` nights gets for the extra guests, as a quote's line: its name and its
 * amount in cents, for the host. The extra guests are those above `fromGuests`, each paying `perGuestPerNight` a night.
 * A listing with no fee set, a stay for no more guests than `fromGuests`, or a fee of 0 gives `undefined`.
 */
export function extraGuestsLineOf(
  extraGuests: ExtraGuests | null,
  guests: number,
  nights: number,
): { label: string; amount: number } | undefined {
  if (extraGuests === null || guests <= extraGuests.fromGuests || extraGuests.perGuestPerNight === 0) {
    return undefined;
  }
  return {
    label: 'Extra guests',
    amount: (guests - extraGuests.fromGuests) * nights * extraGuests.perGuestPerNight,
  };
}
