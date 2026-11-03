import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyBookingController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifyBookingController';

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

/** The shapes only: which quote may be booked, and whether its nights are free, is the domain's to refuse behind the 202. */
const BookBodySchema = {
  type: 'object',
  required: ['quoteId'],
  properties: { quoteId: { type: 'string' } },
} as const;

/** The shapes only: the dates are strings, and whether they are a stay the listing gives is the domain's to refuse behind the 202. */
const ChangeDatesBodySchema = {
  type: 'object',
  required: ['checkIn', 'checkOut'],
  properties: { checkIn: { type: 'string' }, checkOut: { type: 'string' } },
} as const;

const ParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

const AcceptedResSchema = {
  202: {
    description: 'Accepted: the booking id is the operation result, read at GET /v1/operations/:operationId',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string', format: 'uuid' } },
  },
  400: RefusedSchema,
} as const;

const BookingLineSchema = {
  type: 'object',
  required: ['label', 'for', 'amount'],
  properties: {
    label: { type: 'string' },
    for: { type: 'string' },
    amount: { type: 'number' },
  },
} as const;

const HistoryEntrySchema = {
  type: 'object',
  required: ['status', 'by', 'at'],
  properties: {
    status: { type: 'string' },
    by: { type: ['string', 'null'], description: 'The account that made the change, or null when nobody did' },
    at: { type: 'string' },
  },
} as const;

const NightlyPriceSchema = {
  type: 'object',
  description:
    'The price of one night of the stay, in cents, before any discount; the prices add up to the nights line (feature 44)',
  required: ['date', 'price'],
  properties: {
    date: { type: 'string' },
    price: { type: 'number' },
  },
} as const;

const HouseRulesSchema = {
  type: 'object',
  description: 'The house rules the quote showed when this booking was made, kept as they were',
  required: ['pets', 'smoking', 'events', 'checkInFrom', 'checkOutBefore'],
  properties: {
    pets: { type: 'boolean' },
    smoking: { type: 'boolean' },
    events: { type: 'boolean' },
    checkInFrom: { type: 'string' },
    checkOutBefore: { type: 'string' },
  },
} as const;

export const BookingSchema = {
  type: 'object',
  required: [
    'id',
    'listingId',
    'travellerId',
    'hostId',
    'checkIn',
    'checkOut',
    'guests',
    'lines',
    'total',
    'nightlyPrices',
    'cancellationPolicy',
    'houseRules',
    'status',
  ],
  properties: {
    id: { type: 'string' },
    listingId: { type: 'string' },
    travellerId: { type: 'string' },
    hostId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'number' },
    lines: { type: 'array', items: BookingLineSchema },
    total: { type: 'number' },
    nightlyPrices: { type: 'array', items: NightlyPriceSchema },
    cancellationPolicy: { type: 'string' },
    houseRules: HouseRulesSchema,
    status: { type: 'string' },
    expiresAt: { type: ['string', 'null'] },
    cancellation: {
      type: 'object',
      description: 'Given only to a cancelled booking: who cancelled it, when, and what is refundable',
      properties: {
        by: { type: 'string' },
        at: { type: 'string' },
        refundable: { type: 'number' },
      },
    },
    refund: {
      type: 'object',
      description:
        'Given only to a cancelled booking: what is owed back, and its status: owed until OpenStay asks the provider, pending while the provider works on it, refunded once it says so (ADR 35)',
      properties: {
        amount: { type: 'number' },
        status: { type: 'string' },
      },
    },
    contact: {
      type: 'object',
      description: 'Given once the booking was confirmed, to each party: the email of the other one, as it signed up',
      required: ['email'],
      properties: { email: { type: 'string' } },
    },
    payment: {
      type: ['object', 'null'],
      description:
        'Given by the booking read: due, pending (a payment under way), requires_action (the traveller must act at actionUrl) or paid, with its fee once paid; declared when the host says it was paid directly, which is never verified; null for a request still waiting. Its dueBy is the deadline a confirmed booking owes its payment by (ADR 34)',
      required: ['status', 'verified', 'amount', 'fee', 'refunded', 'disputed'],
      properties: {
        status: { type: 'string' },
        verified: {
          type: 'boolean',
          description:
            'True only for a payment the provider said succeeded; a declared payment is never verified (feature 36)',
        },
        disputed: {
          type: 'boolean',
          description:
            "True while a dispute the traveller's bank opened on the payment is open: the host's payout waits for it (feature 39)",
        },
        dispute: {
          type: 'object',
          description: 'Given once the provider closed a dispute on the payment: its outcome, won or lost (feature 39)',
          required: ['outcome'],
          properties: { outcome: { type: 'string' } },
        },
        amount: { type: 'number' },
        fee: { type: 'number' },
        refunded: {
          type: 'number',
          description: 'What the provider refunded so far, in cents (ADR 35)',
        },
        dueBy: {
          type: 'string',
          description: 'When the payment is due, ISO 8601: a confirmed booking unpaid past it lapses (ADR 34)',
        },
        actionUrl: {
          type: 'string',
          description: 'Where the traveller acts, given by the provider while the payment requires action',
        },
      },
    },
  },
} as const;

const ConditionsEntrySchema = {
  type: 'object',
  required: [
    'version',
    'since',
    'by',
    'checkIn',
    'checkOut',
    'guests',
    'lines',
    'total',
    'cancellationPolicy',
    'houseRules',
  ],
  properties: {
    version: { type: 'number', description: 'From 1: the booking itself, then one more with each change of dates' },
    since: { type: 'string', description: 'When this version began' },
    by: { type: 'string', description: 'The account that brought this version' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'number' },
    lines: { type: 'array', items: BookingLineSchema },
    total: { type: 'number' },
    cancellationPolicy: { type: 'string' },
    houseRules: HouseRulesSchema,
  },
} as const;

const BookingsResSchema = {
  200: { description: 'Success', type: 'array', items: BookingSchema },
  401: RefusedSchema,
} as const;

/**
 * The bookings under /v1/bookings and /v1/listings/:id/bookings: booking is a command answered 202; the reads are queries,
 * each for those who may see the booking (the traveller who made it and the host) or the listing's bookings (its host).
 * A context is mounted once, at the root, so each route states its full path (see createApplication).
 */
export const bookingRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifyBookingController({ module: bookingModule });

  fastify.post(
    '/bookings',
    { schema: { tags: ['bookings'], body: BookBodySchema, response: AcceptedResSchema } },
    controller.book.bind(controller),
  );

  fastify.get(
    '/bookings/:id/history',
    {
      schema: {
        tags: ['bookings'],
        params: ParamsSchema,
        response: {
          200: { description: 'Success, oldest first', type: 'array', items: HistoryEntrySchema },
          401: RefusedSchema,
          404: RefusedSchema,
        },
      },
    },
    controller.getHistory.bind(controller),
  );

  fastify.get(
    '/bookings/:id/conditions',
    {
      schema: {
        tags: ['bookings'],
        params: ParamsSchema,
        response: {
          200: { description: 'Success, oldest first', type: 'array', items: ConditionsEntrySchema },
          401: RefusedSchema,
          404: RefusedSchema,
        },
      },
    },
    controller.getConditions.bind(controller),
  );

  fastify.get(
    '/bookings/mine',
    { schema: { tags: ['bookings'], response: BookingsResSchema } },
    controller.listMine.bind(controller),
  );

  fastify.get(
    '/bookings/:id',
    {
      schema: {
        tags: ['bookings'],
        params: ParamsSchema,
        response: {
          200: BookingSchema,
          401: RefusedSchema,
          404: RefusedSchema,
        },
      },
    },
    controller.getBooking.bind(controller),
  );

  fastify.get(
    '/listings/:id/bookings',
    {
      schema: {
        tags: ['bookings'],
        params: ParamsSchema,
        response: {
          200: { description: 'Success', type: 'array', items: BookingSchema },
          401: RefusedSchema,
          404: RefusedSchema,
        },
      },
    },
    controller.listOfListing.bind(controller),
  );

  fastify.post(
    '/bookings/:id/accept',
    { schema: { tags: ['bookings'], params: ParamsSchema, response: AcceptedResSchema } },
    controller.acceptRequest.bind(controller),
  );

  fastify.post(
    '/bookings/:id/decline',
    { schema: { tags: ['bookings'], params: ParamsSchema, response: AcceptedResSchema } },
    controller.declineRequest.bind(controller),
  );

  fastify.post(
    '/bookings/:id/cancel',
    { schema: { tags: ['bookings'], params: ParamsSchema, response: AcceptedResSchema } },
    controller.cancel.bind(controller),
  );

  fastify.post(
    '/bookings/:id/change-dates',
    {
      schema: {
        tags: ['bookings'],
        params: ParamsSchema,
        body: ChangeDatesBodySchema,
        response: AcceptedResSchema,
      },
    },
    controller.changeDates.bind(controller),
  );

  done();
};
