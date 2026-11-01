import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Account, AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import { isUniqueViolation } from '../database';
import { isProblem, isRecord, Problem } from '../listings/listing-description';
import { ownedListing } from '../listings/listings.routes';
import type { ListingStore } from '../listings/listing-store';
import type { QuoteStore } from '../quotes/quote-store';
import type { BookingStore } from './booking-store';

const SIGN_IN_REQUIRED: Problem = { status: 401, error: 'a valid bearer token is required' };
const BODY_IS_NOT_OBJECT: Problem = { status: 400, error: 'the body must be a JSON object' };
const NO_SUCH_QUOTE: Problem = { status: 404, error: 'there is no such quote' };
const QUOTE_EXPIRED: Problem = { status: 409, error: 'the quote is no longer valid' };
const NOT_PUBLISHED: Problem = { status: 409, error: 'the listing is no longer published' };
const NOT_BOOKABLE: Problem = { status: 409, error: 'one of the nights cannot be booked' };
const NO_SUCH_BOOKING: Problem = { status: 404, error: 'there is no such booking' };
const MAX_KEY_LENGTH = 255;

function fail(reply: FastifyReply, problem: Problem) {
  return reply.code(problem.status).send({ error: problem.error });
}

/** The quote a booking request names: a body with a `quoteId` string. */
function describeBookingRequest(body: unknown): string | Problem {
  if (!isRecord(body)) {
    return BODY_IS_NOT_OBJECT;
  }
  if (typeof body.quoteId !== 'string') {
    return { status: 400, error: 'quoteId must be a string' };
  }
  return body.quoteId;
}

/**
 * The `Idempotency-Key` header, when one is sent: a key of 1 to 255 characters that is not only spaces. A header that is
 * missing is no key at all.
 */
function describeIdempotencyKey(header: unknown): string | undefined | Problem {
  if (header === undefined) {
    return undefined;
  }
  if (typeof header !== 'string' || header.trim() === '' || header.length > MAX_KEY_LENGTH) {
    return {
      status: 422,
      error: `the Idempotency-Key must be a key of 1 to ${MAX_KEY_LENGTH} characters, and not only spaces`,
    };
  }
  return header;
}

/**
 * Books the stay of `quoteId` for `traveller`, inside a write transaction. A key the traveller already used answers that
 * booking, and makes no new one. Otherwise the quote must be the traveller's and still valid, its listing still
 * published, and each of its nights still free.
 */
function bookFromQuote(
  stores: { quotes: QuoteStore; listings: ListingStore; bookings: BookingStore },
  traveller: Account,
  quoteId: string,
  key: string | undefined,
): { id: string } | Problem {
  const { quotes, listings, bookings } = stores;
  if (key !== undefined) {
    const earlier = bookings.findByIdempotencyKey(traveller.id, key);
    if (earlier) {
      return { id: earlier.id };
    }
  }
  const stored = quotes.find(quoteId);
  if (!stored || stored.requesterId !== traveller.id) {
    return NO_SUCH_QUOTE;
  }
  const { quote } = stored;
  if (Date.parse(quote.validUntil) <= Date.now()) {
    return QUOTE_EXPIRED;
  }
  const listing = listings.find(quote.listingId);
  if (!listing || listing.status !== 'published') {
    return NOT_PUBLISHED;
  }
  if (listings.unavailableNights(listing.id, quote.checkIn, quote.checkOut).size > 0) {
    return NOT_BOOKABLE;
  }
  const id = bookings.create({ quote, travellerId: traveller.id, hostId: listing.hostId, idempotencyKey: key });
  return { id };
}

/**
 * Registers the booking routes on `api`, which is already under the API prefix. A booking is seen by its traveller and
 * by the host of its listing, and by nobody else.
 */
export function registerBookingRoutes(
  api: FastifyInstance,
  bookings: BookingStore,
  quotes: QuoteStore,
  listings: ListingStore,
  accounts: AccountStore,
): void {
  api.post('/bookings', async (request, reply) => {
    const traveller = accountOf(accounts, request.headers.authorization);
    if (!traveller) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const quoteId = describeBookingRequest(request.body);
    if (isProblem(quoteId)) {
      return fail(reply, quoteId);
    }
    const key = describeIdempotencyKey(request.headers['idempotency-key']);
    if (isProblem(key)) {
      return fail(reply, key);
    }
    try {
      const outcome = bookings.transaction(() =>
        bookFromQuote({ quotes, listings, bookings }, traveller, quoteId, key),
      );
      if (isProblem(outcome)) {
        return fail(reply, outcome);
      }
      return reply.code(201).send({ id: outcome.id });
    } catch (error) {
      // The database refuses a night that another booking took first, whatever the checks above saw.
      if (isUniqueViolation(error)) {
        return fail(reply, NOT_BOOKABLE);
      }
      throw error;
    }
  });

  // Registered before `/bookings/:id` so that `mine` is not taken for an id.
  api.get('/bookings/mine', async (request, reply) => {
    const account = accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    return reply.code(200).send(bookings.listByTraveller(account.id));
  });

  api.get<{ Params: { id: string } }>('/bookings/:id', async (request, reply) => {
    const account = accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const booking = bookings.find(request.params.id);
    if (!booking || (booking.travellerId !== account.id && booking.hostId !== account.id)) {
      return fail(reply, NO_SUCH_BOOKING);
    }
    return reply.code(200).send(booking);
  });

  // The bookings of a listing, for its host only: the same rule as for changing the listing.
  api.get<{ Params: { id: string } }>('/listings/:id/bookings', async (request, reply) => {
    const account = accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const found = ownedListing(listings, request.params.id, account);
    if (isProblem(found)) {
      return fail(reply, found);
    }
    return reply.code(200).send(bookings.listByListing(found.id));
  });
}
