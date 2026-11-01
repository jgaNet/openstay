import type { FastifyInstance, FastifyReply } from 'fastify';
import type { AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import { dayOfWeekOf } from '../listings/arrival-days';
import { startsInWindow } from '../listings/booking-window';
import { todayUtc } from '../listings/dates';
import { Problem, isProblem } from '../listings/listing-description';
import type { ListingStore } from '../listings/listing-store';
import { describeQuoteRequest } from './quote-request';
import { nightPrices } from '../listings/seasonal-prices';
import { priceStay } from './quote-pricing';
import type { QuoteStore } from './quote-store';

const SIGN_IN_REQUIRED: Problem = { status: 401, error: 'a valid bearer token is required' };
const NOT_FOUND: Problem = { status: 404, error: 'there is no such listing' };
const OWN_LISTING: Problem = { status: 403, error: 'the host of a listing cannot ask for a quote on it' };
const NO_SUCH_QUOTE: Problem = { status: 404, error: 'there is no such quote' };
const NOT_BOOKABLE: Problem = { status: 409, error: 'one of the nights cannot be booked' };

function fail(reply: FastifyReply, problem: Problem) {
  return reply.code(problem.status).send({ error: problem.error });
}

/**
 * Registers the quote routes on `api`, which is already under the API prefix. A quote is valid for `quoteTtlSeconds`
 * seconds after it is given, and only the account that asked for it may read it.
 */
export function registerQuoteRoutes(
  api: FastifyInstance,
  quotes: QuoteStore,
  listings: ListingStore,
  accounts: AccountStore,
  quoteTtlSeconds: number,
): void {
  api.post('/quotes', async (request, reply) => {
    const account = accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const asked = describeQuoteRequest(request.body);
    if (isProblem(asked)) {
      return fail(reply, asked);
    }
    const listing = listings.find(asked.listingId);
    if (!listing) {
      return fail(reply, NOT_FOUND);
    }
    if (listing.hostId === account.id) {
      return fail(reply, OWN_LISTING);
    }
    // An unpublished listing is no listing to anyone but its host, as it is for the listing routes.
    if (listing.status !== 'published') {
      return fail(reply, NOT_FOUND);
    }
    const { range, guests } = asked;
    const nights = range.nights.length;
    if (guests > listing.capacity) {
      return fail(reply, { status: 422, error: `the listing takes at most ${listing.capacity} guests` });
    }
    const today = todayUtc();
    if (range.from < today) {
      return fail(reply, { status: 422, error: 'the check-in cannot be before today' });
    }
    if (nights < listing.minNights || nights > listing.maxNights) {
      return fail(reply, {
        status: 422,
        error: `the listing takes stays of ${listing.minNights} to ${listing.maxNights} nights`,
      });
    }
    if (!startsInWindow(listing.bookingWindow, range.from, today)) {
      const { minNoticeDays, maxAdvanceDays } = listing.bookingWindow;
      return fail(reply, {
        status: 422,
        error: `the listing takes stays that start from ${minNoticeDays} to ${maxAdvanceDays} days from today`,
      });
    }
    const { arrivalDays } = listing;
    if (!arrivalDays.checkInDays.includes(dayOfWeekOf(range.from))) {
      return fail(reply, {
        status: 422,
        error: `the listing takes stays that start on ${arrivalDays.checkInDays.join(', ')}`,
      });
    }
    if (!arrivalDays.checkOutDays.includes(dayOfWeekOf(range.to))) {
      return fail(reply, {
        status: 422,
        error: `the listing takes stays that end on ${arrivalDays.checkOutDays.join(', ')}`,
      });
    }
    if (listings.unavailableNights(listing.id, range.from, range.to).size > 0) {
      return fail(reply, NOT_BOOKABLE);
    }

    // Each night costs its own price: its season's, or the listing's nightly price where no season covers it.
    const seasons = listings.seasonalPricesOf(listing.id, range.from, range.to);
    const { lines, total } = priceStay(listing, nightPrices(range.nights, listing.nightlyPrice, seasons), guests);
    const validUntil = new Date(Date.now() + quoteTtlSeconds * 1000).toISOString();
    const id = quotes.create(account.id, {
      listingId: listing.id,
      checkIn: range.from,
      checkOut: range.to,
      guests,
      nights,
      lines,
      total,
      cancellationPolicy: listing.cancellationPolicy,
      validUntil,
      houseRules: listing.houseRules,
    });
    return reply.code(201).send({ id });
  });

  api.get<{ Params: { id: string } }>('/quotes/:id', async (request, reply) => {
    const account = accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const stored = quotes.find(request.params.id);
    if (!stored || stored.requesterId !== account.id) {
      return fail(reply, NO_SUCH_QUOTE);
    }
    return reply.code(200).send(stored.quote);
  });
}
