import type { Account } from '../accounts/account-store';
import { dayOfWeekOf } from '../listings/arrival-days';
import { startsInWindow } from '../listings/booking-window';
import { daysBetween } from '../listings/dates';
import type { NightRange } from '../listings/calendar';
import type { Listing } from '../listings/listing';
import type { ListingStore } from '../listings/listing-store';
import type { Problem } from '../listings/listing-description';
import { nightPrices } from '../listings/seasonal-prices';
import type { Promotion } from '../promotions/promotion-code';
import { priceStay } from './quote-pricing';
import type { NightlyPrice, QuoteLine } from './quote';

export const NOT_BOOKABLE: Problem = { status: 409, error: 'one of the nights cannot be booked' };
const NOT_FOUND: Problem = { status: 404, error: 'there is no such listing' };
const OWN_LISTING: Problem = { status: 403, error: 'the host of a listing cannot ask for a quote on it' };

/**
 * The listing a stay is asked for at, by `account`: the listing itself, or a refusal. A listing that does not exist, or
 * one not published (which its host may see, but no one else), is no listing to the account (404). The host of a listing
 * asks for no stay at it (403).
 */
export async function listingForStay(
  listings: ListingStore,
  listingId: string,
  account: Account,
): Promise<Listing | Problem> {
  const listing = await listings.find(listingId);
  if (!listing) {
    return NOT_FOUND;
  }
  if (listing.hostId === account.id) {
    return OWN_LISTING;
  }
  if (listing.status !== 'published') {
    return NOT_FOUND;
  }
  return listing;
}

/**
 * What a stay of `range` for `guests` guests at `listing` is refused for, on the day `today`, given the nights that cannot
 * be booked (`unavailable`): the guests, the check-in day, the stay's length, the booking window, the arrival and the
 * departure days, and the nights. Undefined when the stay is one the listing takes.
 */
export function refuseStay(
  listing: Listing,
  range: NightRange,
  guests: number,
  today: string,
  unavailable: ReadonlySet<string>,
): Problem | undefined {
  const nights = range.nights.length;
  if (guests > listing.capacity) {
    return { status: 422, error: `the listing takes at most ${listing.capacity} guests` };
  }
  if (range.from < today) {
    return { status: 422, error: 'the check-in cannot be before today' };
  }
  if (nights < listing.minNights || nights > listing.maxNights) {
    return {
      status: 422,
      error: `the listing takes stays of ${listing.minNights} to ${listing.maxNights} nights`,
    };
  }
  if (!startsInWindow(listing.bookingWindow, range.from, today)) {
    const { minNoticeDays, maxAdvanceDays } = listing.bookingWindow;
    return {
      status: 422,
      error: `the listing takes stays that start from ${minNoticeDays} to ${maxAdvanceDays} days from today`,
    };
  }
  const { arrivalDays } = listing;
  if (!arrivalDays.checkInDays.includes(dayOfWeekOf(range.from))) {
    return {
      status: 422,
      error: `the listing takes stays that start on ${arrivalDays.checkInDays.join(', ')}`,
    };
  }
  if (!arrivalDays.checkOutDays.includes(dayOfWeekOf(range.to))) {
    return {
      status: 422,
      error: `the listing takes stays that end on ${arrivalDays.checkOutDays.join(', ')}`,
    };
  }
  return unavailable.size > 0 ? NOT_BOOKABLE : undefined;
}

/**
 * The lines, total, nightly prices and promotion code of a stay of `range` for `guests` guests, on the day `today`, at the
 * listing's terms as they are now, with the promotion code `promotion` given to it, if any. Each night costs its own price:
 * its season's, or the listing's nightly price where no season covers it. `nightlyPrices` lists them in date order, before
 * any discount.
 */
export async function priceFor(
  listings: ListingStore,
  listing: Listing,
  range: NightRange,
  guests: number,
  today: string,
  promotion?: Promotion,
): Promise<{ lines: QuoteLine[]; total: number; code: string | null; nightlyPrices: NightlyPrice[] }> {
  const seasons = await listings.seasonalPricesOf(listing.id, range.from, range.to);
  const prices = nightPrices(range.nights, listing.nightlyPrice, seasons);
  const priced = priceStay(listing, prices, guests, daysBetween(today, range.from), promotion);
  return {
    ...priced,
    nightlyPrices: range.nights.map((date, index) => ({ date, price: prices[index] })),
  };
}
