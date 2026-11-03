import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Account, AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import { isUniqueViolation } from '../database';
import { nightsBetween, todayUtc } from '../listings/dates';
import { describeNights, type NightRange } from '../listings/calendar';
import { isProblem, isRecord, Problem } from '../listings/listing-description';
import { seenListing } from '../listings/listings.routes';
import type { ListingStore } from '../listings/listing-store';
import type { QuoteStore } from '../quotes/quote-store';
import { NOT_BOOKABLE, priceFor, refuseStay } from '../quotes/stay-terms';
import type { PromotionCodeStore } from '../promotions/promotion-code-store';
import type { HoldStore } from '../holds/hold-store';
import type { NoticeSender } from '../notices/notice-sender';
import { mayManage, type Standing, standingOn } from '../organisations/access';
import type { OrganisationStore } from '../organisations/organisation-store';
import { PaymentProvider, ProviderError } from '../payments/payment-provider';
import type { PaymentStore } from '../payments/payment-store';
import { bookingPaymentOf, type BookingPayment } from '../payments/payment';
import { refundableAmount } from './cancellation';
import { automaticDue } from './booking-refund';
import { contactFor, type Contact } from './contact';
import type { Booking, CancelledBy } from './booking';
import type { BookingStore } from './booking-store';

const SIGN_IN_REQUIRED: Problem = { status: 401, error: 'a valid bearer token is required' };
const BODY_IS_NOT_OBJECT: Problem = { status: 400, error: 'the body must be a JSON object' };
const NO_SUCH_QUOTE: Problem = { status: 404, error: 'there is no such quote' };
const QUOTE_EXPIRED: Problem = { status: 409, error: 'the quote is no longer valid' };
const NOT_PUBLISHED: Problem = { status: 409, error: 'the listing is no longer published' };
const NO_CODE_USES_LEFT: Problem = { status: 409, error: 'the promotion code has no uses left' };
const NO_SUCH_BOOKING: Problem = { status: 404, error: 'there is no such booking' };
const NOT_THE_HOST: Problem = {
  status: 403,
  error: 'only the host of the listing, or a manager of its organisation, can decide on a request',
};
const NOT_A_CANCELLER: Problem = {
  status: 403,
  error: 'only the traveller, the host of the listing or a manager of its organisation can cancel a booking',
};
const NOT_THE_TRAVELLER: Problem = { status: 403, error: 'only the traveller of the booking can change its dates' };
const REQUEST_EXPIRED: Problem = { status: 409, error: 'the request has expired' };
const NOT_WAITING: Problem = { status: 409, error: 'the booking is not waiting for a decision' };
const NOT_CONFIRMED: Problem = { status: 409, error: 'only a confirmed booking can be cancelled' };
const NOT_CONFIRMED_FOR_DATES: Problem = { status: 409, error: 'only a confirmed booking can have its dates changed' };
const ALREADY_CANCELLED: Problem = { status: 409, error: 'the booking is already cancelled' };
const NOT_THE_TRAVELLER_TO_PAY: Problem = { status: 403, error: 'only the traveller of the booking can pay for it' };
const NOT_CONFIRMED_FOR_PAYMENT: Problem = { status: 409, error: 'only a confirmed booking can be paid' };
const ALREADY_PAID: Problem = { status: 409, error: 'the booking is already paid' };
const DATES_PAID: Problem = {
  status: 409,
  error: 'the booking is being paid or is paid, so its dates cannot change',
};
const DECLARED_NOT_PAYABLE: Problem = {
  status: 409,
  error: 'the booking is declared paid by its host, so it cannot be paid at the payment provider',
};
const NOT_THE_HOST_TO_DECLARE: Problem = {
  status: 403,
  error: 'only the host of the listing, or a manager of its organisation, can declare a booking paid',
};
const NOT_CONFIRMED_TO_DECLARE: Problem = { status: 409, error: 'only a confirmed booking can be declared paid' };
const ALREADY_DECLARED: Problem = { status: 409, error: 'the booking is already declared paid' };
const PAYMENT_UNDER_WAY: Problem = {
  status: 409,
  error: 'a payment of the booking is under way at the payment provider',
};
const PAYMENTS_NOT_SET_UP: Problem = { status: 503, error: 'payments are not set up on this server' };
const PAYMENT_NOT_MADE: Problem = {
  status: 502,
  error: 'the payment could not be made at the payment provider; try again',
};
const MAX_KEY_LENGTH = 255;
const NOT_THE_HOST_TO_REFUND: Problem = {
  status: 403,
  error: 'only the host of the listing, or a manager of its organisation, can refund a booking',
};
const AMOUNT_NOT_CENTS: Problem = { status: 400, error: 'amount must be a whole number of cents, at least 1' };
const REASON_NOT_TEXT: Problem = { status: 400, error: 'reason must be a string of 1 to 200 characters' };
const NOT_PAID_TO_REFUND: Problem = { status: 409, error: 'only a booking that was paid can be refunded' };
const OVER_PAID: Problem = {
  status: 409,
  error: 'the refunds of the booking would be more than what was paid, counting those already owed',
};
const MAX_REASON_LENGTH = 200;

function fail(reply: FastifyReply, problem: Problem) {
  return reply.code(problem.status).send({ error: problem.error });
}

/**
 * What `account` is to a booking: its traveller, and how it stands to the booking's listing (its host, a manager or a
 * viewer of the listing's organisation, or none).
 */
interface Stance {
  readonly traveller: boolean;
  readonly standing: Standing;
}

async function stanceOn(
  booking: Booking,
  account: Account,
  listings: ListingStore,
  organisations: OrganisationStore,
): Promise<Stance> {
  const listing = await listings.find(booking.listingId);
  return {
    traveller: booking.travellerId === account.id,
    standing: listing ? await standingOn(listing, account, organisations) : undefined,
  };
}

/** Whether the stance is one of the parties to the booking, who see it: its traveller, or one who stands to its listing. */
function isParty(stance: Stance): boolean {
  return stance.traveller || stance.standing !== undefined;
}

/** Whether the stance is on the host's side: the host of the listing, or a manager of its organisation. */
function isHostSide(stance: Stance): boolean {
  return mayManage(stance.standing);
}

/** The booking `id`, when `account` may see it: undefined otherwise, which is the same answer as for no booking. */
async function bookingSeenBy(
  bookings: BookingStore,
  listings: ListingStore,
  organisations: OrganisationStore,
  id: string,
  account: Account,
): Promise<Booking | undefined> {
  const booking = await bookings.find(id);
  return booking && isParty(await stanceOn(booking, account, listings, organisations)) ? booking : undefined;
}

/**
 * The booking as `account` sees it: with the other party's contact, once the stay is agreed, and its payment, which is
 * `null` while a request still waits for its host, and with the deadline it owes its payment by.
 */
export async function seenBy(
  booking: Booking,
  account: Account,
  accounts: AccountStore,
  payments: PaymentStore,
  bookings: BookingStore,
): Promise<Booking & { contact?: Contact; payment: BookingPayment | null }> {
  const contact = await contactFor(booking, account, accounts);
  const payment = bookingPaymentOf(
    booking,
    await payments.forBooking(booking.id),
    await bookings.dueBy(booking),
    await bookings.refundedOf(booking.id),
    await payments.isDeclared(booking.id),
    await payments.disputesOf(booking.id),
  );
  return contact === undefined ? { ...booking, payment } : { ...booking, contact, payment };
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
async function bookFromQuote(
  stores: {
    quotes: QuoteStore;
    listings: ListingStore;
    bookings: BookingStore;
    holds: HoldStore;
    promotionCodes: PromotionCodeStore;
  },
  traveller: Account,
  quoteId: string,
  key: string | undefined,
  requestTtlSeconds: number,
): Promise<{ id: string } | Problem> {
  const { quotes, listings, bookings, holds, promotionCodes } = stores;
  if (key !== undefined) {
    const earlier = await bookings.findByIdempotencyKey(traveller.id, key);
    if (earlier) {
      return { id: earlier.id };
    }
  }
  const stored = await quotes.find(quoteId);
  if (!stored || stored.requesterId !== traveller.id) {
    return NO_SUCH_QUOTE;
  }
  const { quote } = stored;
  if (Date.parse(quote.validUntil) <= Date.now()) {
    return QUOTE_EXPIRED;
  }
  const listing = await listings.find(quote.listingId);
  if (!listing || listing.status !== 'published') {
    return NOT_PUBLISHED;
  }
  if ((await listings.unavailableNights(listing.id, quote.checkIn, quote.checkOut, traveller.id)).size > 0) {
    return NOT_BOOKABLE;
  }
  // A code the quote applied takes one of its uses. Checked here, under the write lock, so that the last use is taken once.
  let promotionCodeId: string | undefined;
  if (quote.code !== null) {
    const code = await promotionCodes.findByCode(listing.id, quote.code);
    if (!code || code.usesLeft < 1) {
      return NO_CODE_USES_LEFT;
    }
    promotionCodeId = code.id;
  }
  const requestExpiresAt =
    listing.bookingMode === 'request' ? new Date(Date.now() + requestTtlSeconds * 1000).toISOString() : undefined;
  const id = await bookings.create({
    quote,
    travellerId: traveller.id,
    hostId: listing.hostId,
    idempotencyKey: key,
    requestExpiresAt,
    promotionCodeId,
  });
  await holds.useUp(traveller.id, listing.id, quote.checkIn, quote.checkOut);
  return { id };
}

/**
 * The host's decision on a request: accepted (confirmed) or declined. Inside a write transaction. Only the host of the
 * listing, or a manager of its organisation, decides, and only while the request is waiting: one that has expired, or was
 * decided already, is refused. The traveller and a viewer see the booking but cannot decide on it; anyone else is told
 * there is no such booking.
 */
async function decideRequest(
  stores: { bookings: BookingStore; listings: ListingStore; organisations: OrganisationStore },
  account: Account,
  id: string,
  decision: 'accept' | 'decline',
): Promise<Booking | Problem> {
  const { bookings, listings, organisations } = stores;
  const booking = await bookings.find(id);
  if (!booking) {
    return NO_SUCH_BOOKING;
  }
  const stance = await stanceOn(booking, account, listings, organisations);
  if (!isParty(stance)) {
    return NO_SUCH_BOOKING;
  }
  if (!isHostSide(stance)) {
    return NOT_THE_HOST;
  }
  if (booking.status === 'expired') {
    return REQUEST_EXPIRED;
  }
  if (booking.status !== 'requested') {
    return NOT_WAITING;
  }
  if (decision === 'accept') {
    await bookings.confirm(id, account.id);
  } else {
    await bookings.decline(id, account.id);
  }
  return (await bookings.find(id)) ?? NO_SUCH_BOOKING;
}

/**
 * Cancels a confirmed booking, inside a write transaction. Its traveller, the host of its listing or a manager of its
 * organisation may cancel it; a viewer may not. Anyone else is told there is no such booking. It is cancelled once: one
 * already cancelled, or not confirmed (a waiting, declined or expired request), is refused. What is owed back is worked
 * out from today, and its nights are free again. A booking its host declared paid owes nothing back through the provider,
 * as the money never went through it.
 */
async function cancelBooking(
  stores: {
    bookings: BookingStore;
    listings: ListingStore;
    organisations: OrganisationStore;
    payments: PaymentStore;
  },
  account: Account,
  id: string,
): Promise<Booking | Problem> {
  const { bookings, listings, organisations, payments } = stores;
  const booking = await bookings.find(id);
  if (!booking) {
    return NO_SUCH_BOOKING;
  }
  const stance = await stanceOn(booking, account, listings, organisations);
  if (!isParty(stance)) {
    return NO_SUCH_BOOKING;
  }
  if (!stance.traveller && !isHostSide(stance)) {
    return NOT_A_CANCELLER;
  }
  if (booking.status === 'cancelled') {
    return ALREADY_CANCELLED;
  }
  if (booking.status !== 'confirmed') {
    return NOT_CONFIRMED;
  }
  const by: CancelledBy = isHostSide(stance) ? 'host' : 'traveller';
  // A declared booking was paid outside OpenStay, so nothing is refunded through the provider. What a host already refunded
  // is not owed again: the cancellation refunds at most what the booking's total leaves.
  const refundable = (await payments.isDeclared(id))
    ? 0
    : Math.min(refundableAmount(booking, by, todayUtc()), booking.total - (await bookings.hostAmountOf(id)));
  await bookings.cancel(id, { by, at: new Date().toISOString(), refundable }, account.id);
  return (await bookings.find(id)) ?? NO_SUCH_BOOKING;
}

/** The refund a host asks for: a body with an integer `amount` of at least 1 cent and a `reason` of 1 to 200 characters. */
function describeHostRefund(body: unknown): { amount: number; reason: string } | Problem {
  if (!isRecord(body)) {
    return BODY_IS_NOT_OBJECT;
  }
  const { amount, reason } = body;
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 1) {
    return AMOUNT_NOT_CENTS;
  }
  if (typeof reason !== 'string') {
    return REASON_NOT_TEXT;
  }
  // Characters, as a reader counts them: a letter outside the basic plane is one, not two.
  const length = Array.from(reason).length;
  if (length < 1 || length > MAX_REASON_LENGTH) {
    return REASON_NOT_TEXT;
  }
  return { amount, reason };
}

/**
 * Asks for a refund of a booking's payment, by its host or a manager of its organisation, inside a write transaction. The
 * refund is of any amount of at least 1 cent, whatever the booking's status, and it is owed until the provider takes it
 * (see the refunds job). Its payment is the first one that succeeded with room for it: what the payment was paid, less
 * what a cancellation or a lapse already owes of it, less the host refunds of it already. So all of a booking's refunds
 * together never exceed what was paid, and a refund that would is refused. Anyone who is not a party to the booking is
 * told there is no such booking; its traveller and a viewer see it but may not refund it.
 */
async function askHostRefund(
  stores: {
    bookings: BookingStore;
    listings: ListingStore;
    organisations: OrganisationStore;
    payments: PaymentStore;
  },
  account: Account,
  id: string,
  body: unknown,
): Promise<{ id: string } | Problem> {
  const { bookings, listings, organisations, payments } = stores;
  const booking = await bookings.find(id);
  if (!booking) {
    return NO_SUCH_BOOKING;
  }
  const stance = await stanceOn(booking, account, listings, organisations);
  if (!isParty(stance)) {
    return NO_SUCH_BOOKING;
  }
  if (!isHostSide(stance)) {
    return NOT_THE_HOST_TO_REFUND;
  }
  const request = describeHostRefund(body);
  if (isProblem(request)) {
    return request;
  }
  const succeeded = (await payments.forBooking(id)).filter(payment => payment.status === 'succeeded');
  if (succeeded.length === 0) {
    return NOT_PAID_TO_REFUND;
  }
  for (const payment of succeeded) {
    const room = payment.amount - automaticDue(booking, payment.amount) - (await bookings.hostAmountOn(payment.id));
    if (request.amount <= room) {
      const refund = await bookings.addHostRefund({
        bookingId: id,
        paymentId: payment.id,
        amount: request.amount,
        reason: request.reason,
        byAccountId: account.id,
      });
      return { id: refund };
    }
  }
  return OVER_PAID;
}

/**
 * Declares a confirmed booking's payment paid directly by its host, in cash or by a transfer they arranged, inside a write
 * transaction. Only the host of its listing or a manager of its organisation may: its traveller and a viewer are refused,
 * and anyone else is told there is no such booking. It is declared once, and only while nothing was paid or is being paid
 * at the provider. OpenStay has no proof of the money, so the payment reads `declared`, never verified: the booking no
 * longer lapses, cannot be paid at the provider, and pays out and refunds nothing through it.
 */
async function declarePaid(
  stores: {
    bookings: BookingStore;
    listings: ListingStore;
    organisations: OrganisationStore;
    payments: PaymentStore;
  },
  account: Account,
  id: string,
): Promise<Booking | Problem> {
  const { bookings, listings, organisations, payments } = stores;
  const booking = await bookings.find(id);
  if (!booking) {
    return NO_SUCH_BOOKING;
  }
  const stance = await stanceOn(booking, account, listings, organisations);
  if (!isParty(stance)) {
    return NO_SUCH_BOOKING;
  }
  if (!isHostSide(stance)) {
    return NOT_THE_HOST_TO_DECLARE;
  }
  if (booking.status !== 'confirmed') {
    return NOT_CONFIRMED_TO_DECLARE;
  }
  if (await payments.isDeclared(id)) {
    return ALREADY_DECLARED;
  }
  const made = await payments.forBooking(id);
  if (made.some(payment => payment.status === 'succeeded')) {
    return ALREADY_PAID;
  }
  if (made.some(payment => payment.status === 'requires_payment' || payment.status === 'requires_action')) {
    return PAYMENT_UNDER_WAY;
  }
  await payments.declare(id, account.id, new Date().toISOString());
  return (await bookings.find(id)) ?? NO_SUCH_BOOKING;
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
async function changeBookingDates(
  stores: {
    bookings: BookingStore;
    listings: ListingStore;
    holds: HoldStore;
    organisations: OrganisationStore;
    payments: PaymentStore;
    promotionCodes: PromotionCodeStore;
  },
  account: Account,
  id: string,
  body: unknown,
): Promise<Booking | Problem> {
  const { bookings, listings, holds, organisations, payments, promotionCodes } = stores;
  const booking = await bookings.find(id);
  if (!booking) {
    return NO_SUCH_BOOKING;
  }
  const stance = await stanceOn(booking, account, listings, organisations);
  if (!isParty(stance)) {
    return NO_SUCH_BOOKING;
  }
  if (!stance.traveller) {
    return NOT_THE_TRAVELLER;
  }
  const range = describeDateChange(body);
  if (isProblem(range)) {
    return range;
  }
  if (booking.status !== 'confirmed') {
    return NOT_CONFIRMED_FOR_DATES;
  }
  // A payment under way or made, or declared paid, is for the total of these dates: they cannot change until it has failed.
  if (await payments.isDeclared(id)) {
    return DATES_PAID;
  }
  if ((await payments.forBooking(id)).some(payment => payment.status !== 'failed')) {
    return DATES_PAID;
  }
  const listing = await listings.find(booking.listingId);
  if (!listing || listing.status !== 'published') {
    return NOT_PUBLISHED;
  }
  const ownNights = new Set(nightsBetween(booking.checkIn, booking.checkOut));
  const taken = new Set(
    [...(await listings.unavailableNights(listing.id, range.from, range.to, account.id))].filter(
      n => !ownNights.has(n),
    ),
  );
  const today = todayUtc();
  const refusal = refuseStay(listing, range, booking.guests, today, taken);
  if (refusal) {
    return refusal;
  }
  // The new stay keeps the promotion code the booking was made with, if any: its use is not taken again.
  const applied = await promotionCodes.appliedTo(id);
  const promotion = applied && { code: applied.code, percent: applied.percent };
  const { lines, total, nightlyPrices } = await priceFor(listings, listing, range, booking.guests, today, promotion);
  await bookings.changeDates(
    id,
    { listingId: listing.id, checkIn: range.from, checkOut: range.to, nightlyPrices, lines, total },
    account.id,
  );
  await holds.useUp(account.id, listing.id, range.from, range.to);
  return (await bookings.find(id)) ?? NO_SUCH_BOOKING;
}

/**
 * Registers the booking routes on `api`, which is already under the API prefix. A booking is seen by its traveller and by
 * whoever stands to its listing as host, manager or viewer, and by nobody else. A request on a listing in request mode
 * waits `requestTtlSeconds` seconds for its host, or a manager, to accept or decline it. The traveller, the host and a
 * manager may cancel a confirmed booking, once. Its traveller pays it at the payment provider, which is `undefined` on a
 * server with none: paying is then refused, and reading payments is not.
 */
export function registerBookingRoutes(
  api: FastifyInstance,
  bookings: BookingStore,
  quotes: QuoteStore,
  promotionCodes: PromotionCodeStore,
  listings: ListingStore,
  holds: HoldStore,
  accounts: AccountStore,
  requestTtlSeconds: number,
  notices: NoticeSender,
  organisations: OrganisationStore,
  payments: PaymentStore,
  provider: PaymentProvider | undefined,
): void {
  api.post('/bookings', async (request, reply) => {
    const traveller = await accountOf(accounts, request.headers.authorization);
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
      const outcome = await bookings.transaction(() =>
        bookFromQuote(
          { quotes, listings, bookings, holds, promotionCodes },
          traveller,
          quoteId,
          key,
          requestTtlSeconds,
        ),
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
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    return reply.code(200).send(await bookings.listByTraveller(account.id));
  });

  api.get<{ Params: { id: string } }>('/bookings/:id', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const booking = await bookingSeenBy(bookings, listings, organisations, request.params.id, account);
    if (!booking) {
      return fail(reply, NO_SUCH_BOOKING);
    }
    return reply.code(200).send(await seenBy(booking, account, accounts, payments, bookings));
  });

  // The changes of a booking's state, the oldest first. Its traveller and its host read them; anyone else is told there
  // is no such booking.
  api.get<{ Params: { id: string } }>('/bookings/:id/history', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const booking = await bookingSeenBy(bookings, listings, organisations, request.params.id, account);
    if (!booking) {
      return fail(reply, NO_SUCH_BOOKING);
    }
    return reply.code(200).send(await bookings.history(booking.id));
  });

  // Every version of the conditions the booking was under, the oldest first, for whoever may read the booking.
  api.get<{ Params: { id: string } }>('/bookings/:id/conditions', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const booking = await bookingSeenBy(bookings, listings, organisations, request.params.id, account);
    if (!booking) {
      return fail(reply, NO_SUCH_BOOKING);
    }
    return reply.code(200).send(await bookings.conditions(booking.id));
  });

  // The host accepts or declines a waiting request. Each answers the booking as it now is.
  for (const decision of ['accept', 'decline'] as const) {
    api.post<{ Params: { id: string } }>(`/bookings/:id/${decision}`, async (request, reply) => {
      const account = await accountOf(accounts, request.headers.authorization);
      if (!account) {
        return fail(reply, SIGN_IN_REQUIRED);
      }
      const outcome = await bookings.transaction(() =>
        decideRequest({ bookings, listings, organisations }, account, request.params.id, decision),
      );
      if (isProblem(outcome)) {
        return fail(reply, outcome);
      }
      return reply.code(200).send(await seenBy(outcome, account, accounts, payments, bookings));
    });
  }

  // The traveller or the host cancels a confirmed booking. The answer is the booking as it now is.
  api.post<{ Params: { id: string } }>('/bookings/:id/cancel', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const outcome = await bookings.transaction(() =>
      cancelBooking({ bookings, listings, organisations, payments }, account, request.params.id),
    );
    if (isProblem(outcome)) {
      return fail(reply, outcome);
    }
    return reply.code(200).send(await seenBy(outcome, account, accounts, payments, bookings));
  });

  // The traveller changes the dates of a confirmed booking. The answer is the booking as it now is. A night another
  // booking took first is refused, as it is for a new booking.
  api.post<{ Params: { id: string } }>('/bookings/:id/change-dates', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    try {
      const outcome = await bookings.transaction(() =>
        changeBookingDates(
          { bookings, listings, holds, organisations, payments, promotionCodes },
          account,
          request.params.id,
          request.body,
        ),
      );
      if (isProblem(outcome)) {
        return fail(reply, outcome);
      }
      return reply.code(200).send(await seenBy(outcome, account, accounts, payments, bookings));
    } catch (error) {
      if (isUniqueViolation(error)) {
        return fail(reply, NOT_BOOKABLE);
      }
      throw error;
    }
  });

  // The traveller pays a confirmed booking's total at the payment provider. A payment under way is given back as it is,
  // with 200, so that asking again never makes a second one; a new payment is made with 201. Its idempotency key counts
  // the payments the booking has had, so a payment that failed is followed by a new one, and two asks at once get one.
  api.post<{ Params: { id: string } }>('/bookings/:id/pay', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const booking = await bookingSeenBy(bookings, listings, organisations, request.params.id, account);
    if (!booking) {
      return fail(reply, NO_SUCH_BOOKING);
    }
    if (booking.travellerId !== account.id) {
      return fail(reply, NOT_THE_TRAVELLER_TO_PAY);
    }
    if (booking.status !== 'confirmed') {
      return fail(reply, NOT_CONFIRMED_FOR_PAYMENT);
    }
    const made = await payments.forBooking(booking.id);
    if (made.some(payment => payment.status === 'succeeded')) {
      return fail(reply, ALREADY_PAID);
    }
    if (await payments.isDeclared(booking.id)) {
      return fail(reply, DECLARED_NOT_PAYABLE);
    }
    // A payment waiting for the traveller, to pay or to act, is given back, with the page to act at if it has one.
    const open = made.find(payment => payment.status === 'requires_payment' || payment.status === 'requires_action');
    if (open) {
      const answer = { paymentId: open.id, payUrl: open.payUrl };
      return reply.code(200).send(open.actionUrl === undefined ? answer : { ...answer, actionUrl: open.actionUrl });
    }
    if (provider === undefined) {
      return fail(reply, PAYMENTS_NOT_SET_UP);
    }
    try {
      const opened = await provider.createPayment(booking.total, booking.id, `payment:${booking.id}:${made.length}`);
      const kept = await payments.keep({
        id: opened.id,
        bookingId: booking.id,
        amount: booking.total,
        status: 'requires_payment',
        payUrl: opened.payUrl,
        createdAt: new Date().toISOString(),
      });
      return reply.code(201).send({ paymentId: kept.id, payUrl: kept.payUrl });
    } catch (error) {
      if (error instanceof ProviderError) {
        return fail(reply, PAYMENT_NOT_MADE);
      }
      throw error;
    }
  });

  // The refunds of a booking, the oldest first: its cancellation's, when it was cancelled, and each a host asked for. Its
  // traveller, host, managers and viewers read them; anyone else is told there is no such booking.
  api.get<{ Params: { id: string } }>('/bookings/:id/refunds', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const booking = await bookingSeenBy(bookings, listings, organisations, request.params.id, account);
    if (!booking) {
      return fail(reply, NO_SUCH_BOOKING);
    }
    return reply.code(200).send(await bookings.refundsOf(booking.id));
  });

  // The host, or a manager of its organisation, refunds part or all of a booking's payment. The answer is the refund's id,
  // and the refund is sent to the provider by the refunds job.
  api.post<{ Params: { id: string } }>('/bookings/:id/refunds', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const outcome = await bookings.transaction(() =>
      askHostRefund({ bookings, listings, organisations, payments }, account, request.params.id, request.body),
    );
    if (isProblem(outcome)) {
      return fail(reply, outcome);
    }
    return reply.code(201).send({ id: outcome.id });
  });

  // The host, or a manager of its organisation, declares a confirmed booking's payment paid directly, which OpenStay never
  // saw. The answer is the booking as it now is, its payment `declared` and not verified.
  api.post<{ Params: { id: string } }>('/bookings/:id/declare-paid', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const outcome = await bookings.transaction(() =>
      declarePaid({ bookings, listings, organisations, payments }, account, request.params.id),
    );
    if (isProblem(outcome)) {
      return fail(reply, outcome);
    }
    return reply.code(200).send(await seenBy(outcome, account, accounts, payments, bookings));
  });

  // The bookings of a listing, for its host, its managers and its viewers: a stranger sees none of them.
  api.get<{ Params: { id: string } }>('/listings/:id/bookings', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return fail(reply, SIGN_IN_REQUIRED);
    }
    const found = await seenListing(listings, organisations, request.params.id, account);
    if (isProblem(found)) {
      return fail(reply, found);
    }
    return reply.code(200).send(await bookings.listByListing(found.id));
  });
}
