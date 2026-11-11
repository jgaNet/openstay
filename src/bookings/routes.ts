import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount } from '../accounts/routes';
import { answerErrors, Refusal } from '../errors';
import { Listings } from '../listings/listings';
import { checkIdempotencyKey, Bookings } from './bookings';
import type { BookingPayments } from '../payments/booking-payments';
import { changedRecently, HostBankDetails } from '../payments/bank-details';
import { MAX_PROOF_BYTES, type Transfers } from '../payments/transfers';

const bookingSchema = {
  type: 'object',
  required: ['quoteId'],
  properties: { quoteId: { type: 'string' } },
} as const;

const proofSchema = {
  type: 'object',
  required: ['name'],
  properties: { name: { type: 'string' } },
} as const;

/** A contest's reason: 1 to 500 characters. */
const contestSchema = {
  type: 'object',
  required: ['reason'],
  properties: { reason: { type: 'string', minLength: 1, maxLength: 500 } },
} as const;

const changeDatesSchema = {
  type: 'object',
  required: ['checkIn', 'checkOut'],
  properties: { checkIn: { type: 'string' }, checkOut: { type: 'string' } },
} as const;

/**
 * The booking routes. Anyone signed in may book from their own quote, and reads the bookings they made or whose listing
 * they host or belong to an organisation of. A host, or a manager of the organisation of a listing, reads its bookings
 * and accepts or declines its requests; a viewer reads them and changes nothing. The traveller, or the host or a manager
 * of a confirmed booking's listing, may cancel it, and its traveller may change its dates. A booking reads with its payment,
 * and its traveller pays it. The host of its listing, or a manager of the organisation, may declare its due payment paid directly
 * (see `BookingPayments.declare`). After a cancellation `afterChange` is called, so the refund it owes is asked of the provider
 * without waiting for the background work's next time.
 */
export async function bookingRoutes(
  app: FastifyInstance,
  {
    accounts,
    listings,
    bookings,
    payments,
    transfers,
    bankDetails,
    afterChange,
  }: {
    accounts: Accounts;
    listings: Listings;
    bookings: Bookings;
    payments: BookingPayments;
    transfers: Transfers;
    bankDetails: HostBankDetails;
    afterChange: () => void;
  },
) {
  app.setErrorHandler(answerErrors);

  // A proof of transfer is the file itself, as the body: its bytes are kept whole, up to the 5 MB a proof may be.
  app.addContentTypeParser(
    'application/octet-stream',
    { parseAs: 'buffer', bodyLimit: MAX_PROOF_BYTES },
    (_request, body, done) => done(null, body),
  );

  const signedIn = requireAccount(accounts);

  app.post<{ Body: { quoteId: string } }>(
    '/bookings',
    { schema: { body: bookingSchema }, preValidation: signedIn },
    async (request, reply) => {
      const header = request.headers['idempotency-key'];
      if (Array.isArray(header)) {
        throw new Refusal(400, 'the Idempotency-Key is given once');
      }
      const key = header === undefined ? undefined : checkIdempotencyKey(header);
      const { id, created } = await bookings.create(request.account!.id, request.body.quoteId, key);
      // A booking made before with the same key answers 200; a booking made now answers 201.
      return reply.code(created ? 201 : 200).send({ id });
    },
  );

  app.get('/bookings/mine', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await bookings.mine(request.account!.id));
  });

  // A booking as its reader sees it, with its payment: `null` for a request still waiting, which owes nothing yet.
  app.get<{ Params: { id: string } }>('/bookings/:id', { preValidation: signedIn }, async (request, reply) => {
    const booking = await bookings.get(request.params.id, request.account!.id);
    return reply.code(200).send({ ...booking, payment: await payments.of(booking) });
  });

  // The bank details a traveller pays a due booking to by transfer: the host's IBAN and holder as they are now, and the booking's
  // id as the transfer's reference. Only the booking's traveller reads them, and only while its payment is due and the host has
  // set bank details; in every other case the booking has none (404). `changedRecently` flags an IBAN that took its value lately.
  app.get<{ Params: { id: string } }>(
    '/bookings/:id/payment-instructions',
    { preValidation: signedIn },
    async (request, reply) => {
      const booking = await bookings.get(request.params.id, request.account!.id);
      const due = booking.travellerId === request.account!.id && (await payments.of(booking))?.status === 'due';
      const details = due ? await bankDetails.forHost(booking.hostId) : undefined;
      if (details === undefined) {
        throw new Refusal(404, 'there are no payment instructions for this booking');
      }
      return reply.code(200).send({
        iban: details.iban,
        holder: details.holder,
        reference: booking.id,
        changedRecently: changedRecently(details.changedAt),
      });
    },
  );

  // The traveller pays the booking's total at the provider: its payment's id and where it is paid, as the provider gave them.
  // Asking again while a payment is under way answers that same payment, and 200; a new payment answers 201. A payment the
  // provider is waiting on the traveller for also answers the `actionUrl` where they act.
  app.post<{ Params: { id: string } }>('/bookings/:id/pay', { preValidation: signedIn }, async (request, reply) => {
    const { paymentId, payUrl, created, actionUrl } = await payments.pay(request.params.id, request.account!.id);
    return reply
      .code(created ? 201 : 200)
      .send(actionUrl === undefined ? { paymentId, payUrl } : { paymentId, payUrl, actionUrl });
  });

  // The host of a booking's listing (or a manager of its organisation) declares its due payment paid directly: in cash, or by a
  // transfer it arranged. The payment then reads `declared`, never verified. Answers the booking as it now stands, with its payment.
  app.post<{ Params: { id: string } }>(
    '/bookings/:id/declare-paid',
    { preValidation: signedIn },
    async (request, reply) => {
      await payments.declare(request.params.id, request.account!.id);
      const booking = await bookings.get(request.params.id, request.account!.id);
      return reply.code(200).send({ ...booking, payment: await payments.of(booking) });
    },
  );

  // The traveller sends the proof of a transfer while the payment is due: the file as the body, its name in `name`. Answers the
  // proof's id, its type (read from its first bytes) and its size.
  app.post<{ Params: { id: string }; Querystring: { name: string }; Body: Buffer }>(
    '/bookings/:id/transfer-proof',
    { schema: { querystring: proofSchema }, preValidation: signedIn },
    async (request, reply) => {
      const content = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
      const proof = await transfers.send(request.params.id, request.account!.id, request.query.name, content);
      return reply.code(201).send(proof);
    },
  );

  // The proof's bytes, with its type, for the traveller and the booking's host side; to anyone else, and while there is none, a 404.
  app.get<{ Params: { id: string } }>(
    '/bookings/:id/transfer-proof',
    { preValidation: signedIn },
    async (request, reply) => {
      const { type, content } = await transfers.file(request.params.id, request.account!.id);
      return reply.code(200).header('content-type', type).send(content);
    },
  );

  // The host side confirms the transfer (the payment is declared paid, never verified) or contests it with a reason (the payment
  // is due again). Each answers the booking as it now stands, with its payment.
  app.post<{ Params: { id: string } }>(
    '/bookings/:id/transfer/confirm',
    { preValidation: signedIn },
    async (request, reply) => {
      await transfers.confirm(request.params.id, request.account!.id);
      const booking = await bookings.get(request.params.id, request.account!.id);
      return reply.code(200).send({ ...booking, payment: await payments.of(booking) });
    },
  );

  app.post<{ Params: { id: string }; Body: { reason: string } }>(
    '/bookings/:id/transfer/contest',
    { schema: { body: contestSchema }, preValidation: signedIn },
    async (request, reply) => {
      // The booking does not lapse here: one whose deadline has passed lapses at the next sweep, on its schedule.
      await transfers.contest(request.params.id, request.account!.id, request.body.reason);
      const booking = await bookings.get(request.params.id, request.account!.id);
      return reply.code(200).send({ ...booking, payment: await payments.of(booking) });
    },
  );

  // The history of a booking, oldest change first: who made each change, and when. Its traveller and its host read it.
  app.get<{ Params: { id: string } }>('/bookings/:id/history', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await bookings.history(request.params.id, request.account!.id));
  });

  // The conditions a booking was under, every version the oldest first: the booking's own, then one per change of dates.
  app.get<{ Params: { id: string } }>(
    '/bookings/:id/conditions',
    { preValidation: signedIn },
    async (request, reply) => {
      return reply.code(200).send(await bookings.conditions(request.params.id, request.account!.id));
    },
  );

  // A host decides a request: accepting confirms the stay, declining frees its nights. Each answers the booking as it now stands.
  app.post<{ Params: { id: string } }>('/bookings/:id/accept', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await bookings.accept(request.params.id, request.account!.id));
  });

  app.post<{ Params: { id: string } }>('/bookings/:id/decline', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await bookings.decline(request.params.id, request.account!.id));
  });

  // The traveller or the host cancels a confirmed stay: its nights are free again and what it owes back is worked out.
  app.post<{ Params: { id: string } }>('/bookings/:id/cancel', { preValidation: signedIn }, async (request, reply) => {
    const cancelled = await bookings.cancel(request.params.id, request.account!.id);
    afterChange();
    return reply.code(200).send(cancelled);
  });

  // The traveller changes the dates of a confirmed stay: the new stay is priced and replaces the lines and total. Answers the booking as it now stands.
  app.post<{ Params: { id: string }; Body: { checkIn: string; checkOut: string } }>(
    '/bookings/:id/change-dates',
    { schema: { body: changeDatesSchema }, preValidation: signedIn },
    async (request, reply) => {
      return reply.code(200).send(await bookings.changeDates(request.params.id, request.account!.id, request.body));
    },
  );

  // The bookings of a listing: read by its host and the members of its organisation, never by anyone else.
  app.get<{ Params: { id: string } }>('/listings/:id/bookings', { preValidation: signedIn }, async (request, reply) => {
    await listings.readableBy(request.params.id, request.account!.id);
    return reply.code(200).send(await bookings.ofListing(request.params.id));
  });
}
