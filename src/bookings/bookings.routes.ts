import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Account, AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import { isUniqueViolation } from '../database';
import { nightsBetween, todayUtc } from '../listings/dates';
import { describeNights, type NightRange } from '../listings/calendar';
import { isProblem, isRecord, Problem } from '../listings/listing-description';
import { ownedListing } from '../listings/listings.routes';
import type { ListingStore } from '../listings/listing-store';
import type { QuoteStore } from '../quotes/quote-store';
import { NOT_BOOKABLE, priceFor, refuseStay } from '../quotes/stay-terms';
import type { HoldStore } from '../holds/hold-store';
import type { NoticeSender } from '../notices/notice-sender';
import { refundableAmount } from './cancellation';
import { contactFor, type Contact } from './contact';
import type { Booking, CancelledBy } from './booking';
import type { BookingStore } from './booking-store';

const SIGN_IN_REQUIRED: Problem = { status: 401, error: 'a valid bearer token is required' };
const BODY_IS_NOT_OBJECT: Problem = { status: 400, error: 'the body must be a JSON object' };
const NO_SUCH_QUOTE: Problem = { status: 404, error: 'there is no such quote' };
const QUOTE_EXPIRED: Problem = { status: 409, error: 'the quote is no longer valid' };
const NOT_PUBLISHED: Problem = { status: 409, error: 'the listing is no longer published' };
const NO_SUCH_BOOKING: Problem = { status: 404, error: 'there is no such booking' };
const NOT_THE_HOST: Problem = { status: 403, error: 'only the host of the listing can decide on a request' };
const NOT_THE_TRAVELLER: Problem = { status: 403, error: 'only the traveller of the booking can change its dates' };
const REQUEST_EXPIRED: Problem = { status: 409, error: 'the request has expired' };
const NOT_WAITING: Problem = { status: 409, error: 'the booking is not waiting for a decision' };
const NOT_CONFIRMED: Problem = { status: 409, error: 'only a confirmed booking can be cancelled' };
const NOT_CONFIRMED_FOR_DATES: Problem = { status: 409, error: 'only a confirmed booking can have its dates changed' };
const ALREADY_CANCELLED: Problem = { status: 409, error: 'the booking is already cancelled' };
const MAX_KEY_LENGTH = 255;

function fail(reply: FastifyReply, problem: Problem) {
  return reply.code(problem.status).send({ error: problem.error });
}

/** Whether `account` is one of the two parties to the booking: its traveller or the host of its listing. */
function isParty(booking: Booking, account: Account): boolean {
  return booking.travellerId === account.id || booking.hostId === account.id;
}

/** The booking as `account` sees it: with the other party's contact, once the stay is agreed. */
export function seenBy(booking: Booking, account: Account, accounts: AccountStore): Booking & { contact?: Contact } {
  const contact = contactFor(booking, account, accounts);
  return contact === undefined ? booking : { ...booking, contact };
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
 * published, and each of its nights still free: not booked or blocked, and not held by another traveller. On a listing in
 * request mode the stay is a request, waiting `requestTtlSeconds` seconds for its host; otherwise it is confirmed at once.
 * The traveller's own holds that share a night with the stay are used up.
 */
function bookFromQuote(
  stores: { quotes: QuoteStore; listings: ListingStore; bookings: BookingStore; holds: HoldStore },
  traveller: Account,
  quoteId: string,
  key: string | undefined,
  requestTtlSeconds: number,
): { id: string } | Problem {
  const { quotes, listings, bookings, holds } = stores;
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
  if (listings.unavailableNights(listing.id, quote.checkIn, quote.checkOut, traveller.id).size > 0) {
    return NOT_BOOKABLE;
  }
  const requestExpiresAt =
    listing.bookingMode === 'request' ? new Date(Date.now() + requestTtlSeconds * 1000).toISOString() : undefined;
  const id = bookings.create({
    quote,
    travellerId: traveller.id,
    hostId: listing.hostId,
    idempotencyKey: key,
    requestExpiresAt,
  });
  holds.useUp(traveller.id, listing.id, quote.checkIn, quote.checkOut);
  return { id };
}

/**
 * The host's decision on a request: accepted (confirmed) or declined. Inside a write transaction. Only the host of the
 * listing decides, and only while the request is waiting: one that has expired, or was decided already, is refused. The
 * traveller sees the booking but cannot decide on it; anyone else is told there is no such booking.
 */
function decideRequest(
  bookings: BookingStore,
  account: Account,
  id: string,
  decision: 'accept' | 'decline',
): Booking | Problem {
  const booking = bookings.find(id);
  if (!booking || !isParty(booking, account)) {
    return NO_SUCH_BOOKING;
  }
  if (booking.hostId !== account.id) {
    return NOT_THE_HOST;
  }
  if (booking.status === 'expired') {
    return REQUEST_EXPIRED;
  }
  if (booking.status !== 'requested') {
    return NOT_WAITING;
  }
  if (decision === 'accept') {
    bookings.confirm(id, account.id);
  } else {
    bookings.decline(id, account.id);
  }
  return bookings.find(id) ?? NO_SUCH_BOOKING;
}

/**
 * Cancels a confirmed booking, inside a write transaction. Its traveller or the host of its listing may cancel it, and
 * anyone else is told there is no such booking. It is cancelled once: one already cancelled, or not confirmed (a waiting,
 * declined or expired request), is refused. What is owed back is worked out from today, and its nights are free again.
 */
function cancelBooking(bookings: BookingStore, account: Account, id: string): Booking | Problem {
  const booking = bookings.find(id);
  if (!booking || !isParty(booking, account)) {
    return NO_SUCH_BOOKING;
  }
  if (booking.status === 'cancelled') {
    return ALREADY_CANCELLED;
  }
  if (booking.status !== 'confirmed') {
    return NOT_CONFIRMED;
  }
  const by: CancelledBy = booking.hostId === account.id ? 'host' : 'traveller';
  const refundable = refundableAmount(booking, by, todayUtc());
  bookings.cancel(id, { by, at: new Date().toISOString(), refundable }, account.id);
  return bookings.find(id) ?? NO_SUCH_BOOKING;
}

/** The new dates of a booking: a body with a `checkIn` and a `checkOut`, read as a range of nights. */
function describeDateChange(body: unknown): NightRange | Problem {
  if (!isRecord(body)) {
    return BODY_IS_NOT_OBJECT;
  }
  return describeNights(body.checkIn, body.checkOut);
}

/**
 * Changes the dates of a confirmed booking, inside a write transaction. Only its traveller may: the host or the other
 * parties are refused, and anyone else is told there is no such booking. The new stay must be one a quote for its dates
 * would be given: the same refusals apply, the booking's own nights aside, which it keeps and does not count as taken.
 * It is priced at the listing's terms today, and its lines and total replace the booking's. The cancellation policy and
 * the house rules stay the booking's own, and the host is not told again: the booking is the same booking.
 */
function changeBookingDates(
  stores: { bookings: BookingStore; listings: ListingStore; holds: HoldStore },
  account: Account,
  id: string,
  body: unknown,
): Booking | Problem {
  const { bookings, listings, holds } = stores;
  const booking = bookings.find(id);
  if (!booking || !isParty(booking, account)) {
    return NO_SUCH_BOOKING;
  }
  if (booking.travellerId !== account.id) {
    return NOT_THE_TRAVELLER;
  }
  const range = describeDateChange(body);
  if (isProblem(range)) {
    return range;
  }
  if (booking.status !== 'confirmed') {
    return NOT_CONFIRMED_FOR_DATES;
  }
  const listing = listings.find(booking.listingId);
  if (!listing || listing.status !== 'published') {
    return NOT_PUBLISHED;
  }
  const ownNights = new Set(nightsBetween(booking.checkIn, booking.checkOut));
  const taken = new Set(
    [...listings.unavailableNights(listing.id, range.from, range.to, account.id)].filter(n => !ownNights.has(n)),
  );
  const refusal = refuseStay(listing, range, booking.guests, todayUtc(), taken);
  if (refusal) {
    return refusal;
  }
  const { lines, total } = priceFor(listings, listing, range, booking.guests);
  bookings.changeDates(
    id,
    { listingId: listing.id, checkIn: range.from, checkOut: range.to, lines, total },
    account.id,
  );
  holds.useUp(account.id, listing.id, range.from, range.to);
  return bookings.find(id) ?? NO_SUCH_BOOKING;
}

/**
 * Registers the booking routes on `api`, which is already under the API prefix. A booking is seen by its traveller and
 * by the host of its listing, and by nobody else. A request on a listing in request mode waits `requestTtlSeconds`
 * seconds for its host to accept or decline it. Either of them may cancel a confirmed booking, once.
 */
export function registerBookingRoutes(
  api: FastifyInstance,
  bookings: BookingStore,
  quotes: QuoteStore,
  listings: ListingStore,
  holds: HoldStore,
  accounts: AccountStore,
  requestTtlSeconds: number,
  notices: NoticeSender,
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
        bookFromQuote({ quotes, listings, bookings, holds }, traveller, quoteId, key, requestTtlSeconds),
      );
      if (isProblem(outcome)) {
        return fail(reply, outcome);
      }
      // The booking is committed now: its notice can be sent.
      notices.wake();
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
    if (!booking || !isParty(booking, account)) {
      return fail(reply, NO_SUCH_BOOKING);
    }
    return reply.code(200).send(seenBy(booking, account, accounts));
  });

  // The changes of a booking's state, the oldest first. Its traveller and its host read them; anyone else is told there
  // is no such booking.
  api.get<{ Params: { id: string } }>('/bookings/:id/history', async (request, reply) => {
    const account = accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const booking = bookings.find(request.params.id);
    if (!booking || !isParty(booking, account)) {
      return fail(reply, NO_SUCH_BOOKING);
    }
    return reply.code(200).send(bookings.history(booking.id));
  });

  // The host accepts or declines a waiting request. Each answers the booking as it now is.
  for (const decision of ['accept', 'decline'] as const) {
    api.post<{ Params: { id: string } }>(`/bookings/:id/${decision}`, async (request, reply) => {
      const account = accountOf(accounts, request.headers.authorization);
      if (!account) {
        return fail(reply, SIGN_IN_REQUIRED);
      }
      const outcome = bookings.transaction(() => decideRequest(bookings, account, request.params.id, decision));
      if (isProblem(outcome)) {
        return fail(reply, outcome);
      }
      return reply.code(200).send(seenBy(outcome, account, accounts));
    });
  }

  // The traveller or the host cancels a confirmed booking. The answer is the booking as it now is.
  api.post<{ Params: { id: string } }>('/bookings/:id/cancel', async (request, reply) => {
    const account = accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const outcome = bookings.transaction(() => cancelBooking(bookings, account, request.params.id));
    if (isProblem(outcome)) {
      return fail(reply, outcome);
    }
    return reply.code(200).send(seenBy(outcome, account, accounts));
  });

  // The traveller changes the dates of a confirmed booking. The answer is the booking as it now is. A night another
  // booking took first is refused, as it is for a new booking.
  api.post<{ Params: { id: string } }>('/bookings/:id/change-dates', async (request, reply) => {
    const account = accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    try {
      const outcome = bookings.transaction(() =>
        changeBookingDates({ bookings, listings, holds }, account, request.params.id, request.body),
      );
      if (isProblem(outcome)) {
        return fail(reply, outcome);
      }
      return reply.code(200).send(seenBy(outcome, account, accounts));
    } catch (error) {
      if (isUniqueViolation(error)) {
        return fail(reply, NOT_BOOKABLE);
      }
      throw error;
    }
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
