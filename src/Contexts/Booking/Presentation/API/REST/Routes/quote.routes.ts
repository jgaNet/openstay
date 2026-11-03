import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyQuoteController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifyQuoteController';

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

/** The shapes only: which stays may be quoted, and for how many guests, is the domain's to refuse behind the 202. */
const QuoteBodySchema = {
  type: 'object',
  required: ['listingId', 'checkIn', 'checkOut', 'guests'],
  properties: {
    listingId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'number' },
    code: { type: ['string', 'null'], description: 'A promotion code of the listing, given or not (feature 43)' },
  },
} as const;

const ParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

const AcceptedResSchema = {
  202: {
    description: 'Accepted: the quote id is the operation result, read at GET /v1/operations/:operationId',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string', format: 'uuid' } },
  },
  400: RefusedSchema,
} as const;

const QuoteLineSchema = {
  type: 'object',
  required: ['label', 'for', 'amount'],
  properties: {
    label: { type: 'string' },
    for: { type: 'string' },
    amount: { type: 'number' },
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
  description: 'The house rules the listing stated when this quote was given, kept as they were',
  required: ['pets', 'smoking', 'events', 'checkInFrom', 'checkOutBefore'],
  properties: {
    pets: { type: 'boolean' },
    smoking: { type: 'boolean' },
    events: { type: 'boolean' },
    checkInFrom: { type: 'string' },
    checkOutBefore: { type: 'string' },
  },
} as const;

const QuoteSummarySchema = {
  type: 'object',
  required: ['id', 'listingId', 'checkIn', 'checkOut', 'guests', 'total', 'validUntil', 'valid'],
  properties: {
    id: { type: 'string' },
    listingId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'number' },
    total: { type: 'number' },
    validUntil: { type: 'string' },
    valid: { type: 'boolean', description: 'Not past its validUntil, booked or not' },
  },
} as const;

const QuoteResSchema = {
  200: {
    description: 'Success',
    type: 'object',
    required: [
      'id',
      'listingId',
      'checkIn',
      'checkOut',
      'guests',
      'nights',
      'lines',
      'total',
      'nightlyPrices',
      'cancellationPolicy',
      'houseRules',
      'validUntil',
      'code',
    ],
    properties: {
      id: { type: 'string' },
      listingId: { type: 'string' },
      checkIn: { type: 'string' },
      checkOut: { type: 'string' },
      guests: { type: 'number' },
      nights: { type: 'number' },
      lines: { type: 'array', items: QuoteLineSchema },
      total: { type: 'number' },
      nightlyPrices: { type: 'array', items: NightlyPriceSchema },
      cancellationPolicy: { type: 'string' },
      houseRules: HouseRulesSchema,
      validUntil: { type: 'string' },
      code: { type: ['string', 'null'], description: 'The promotion code the quote applied, in capitals, or null' },
    },
  },
  401: RefusedSchema,
  404: RefusedSchema,
} as const;

/**
 * The quotes under /v1/quotes: asking is a command answered 202, reading is a query for the traveller who asked. A
 * context is mounted once, at the root, so each route states its full path (the listings' own, the calendar and the
 * search, are the same: see createApplication).
 */
export const quoteRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifyQuoteController({ module: bookingModule });

  fastify.post(
    '/quotes',
    { schema: { tags: ['quotes'], body: QuoteBodySchema, response: AcceptedResSchema } },
    controller.quote.bind(controller),
  );

  fastify.get(
    '/quotes/mine',
    {
      schema: {
        tags: ['quotes'],
        response: {
          200: { description: 'Success, the most recently given first', type: 'array', items: QuoteSummarySchema },
          401: RefusedSchema,
        },
      },
    },
    controller.listMyQuotes.bind(controller),
  );

  fastify.get(
    '/quotes/:id',
    { schema: { tags: ['quotes'], params: ParamsSchema, response: QuoteResSchema } },
    controller.get.bind(controller),
  );

  done();
};
