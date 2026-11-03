/**
 * The body is checked for its shape only: a field missing or of the wrong type is a 400. Whether the stay can be
 * quoted (a day that is real, a stay of at least one night, a listing that takes it) is the domain's to refuse, as the
 * operation's error.
 */
export const QuoteBodySchema = {
  type: 'object',
  required: ['listingId', 'checkIn', 'checkOut', 'guests'],
  properties: {
    listingId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'number' },
    code: {
      type: 'string',
      description: 'A promotion code of the listing; a code it does not have, or with no use left, refuses the quote',
    },
  },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

const AcceptedSchema = {
  type: 'object',
  required: ['operationId'],
  properties: { operationId: { type: 'string' } },
} as const;

export const QuoteStayResSchema = {
  202: { ...AcceptedSchema, description: 'Accepted: the quote id is the operation result' },
  401: RefusedSchema,
} as const;

/** The house rules a quote shows: what is allowed, and the times of arrival and departure, as HH:MM. */
const HouseRulesSchema = {
  type: 'object',
  required: ['pets', 'smoking', 'events', 'checkInFrom', 'checkOutBefore'],
  properties: {
    pets: { type: 'boolean' },
    smoking: { type: 'boolean' },
    events: { type: 'boolean' },
    checkInFrom: { type: 'string' },
    checkOutBefore: { type: 'string' },
  },
} as const;

const LineSchema = {
  type: 'object',
  required: ['label', 'for', 'amount'],
  properties: {
    label: { type: 'string' },
    for: { type: 'string', enum: ['host', 'external', 'platform'] },
    amount: { type: 'number' },
  },
} as const;

/** A quote in the caller's list: its stay and total, when it stops being valid, and whether it is still valid (ADR 28). */
const MyQuoteSchema = {
  type: 'object',
  required: ['id', 'listingId', 'checkIn', 'checkOut', 'guests', 'total', 'validUntil', 'valid'],
  properties: {
    id: { type: 'string' },
    listingId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'number' },
    total: { type: 'number' },
    validUntil: { type: 'string', description: 'When the quote stops being valid, an ISO instant' },
    valid: { type: 'boolean', description: 'Not past its validUntil, booked or not' },
  },
} as const;

export const GetMyQuotesResSchema = {
  200: { type: 'array', items: MyQuoteSchema, description: 'The most recently given first' },
  401: RefusedSchema,
} as const;

export const GetQuoteResSchema = {
  200: {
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
      'cancellationPolicy',
      'houseRules',
      'validUntil',
    ],
    properties: {
      id: { type: 'string' },
      listingId: { type: 'string' },
      checkIn: { type: 'string' },
      checkOut: { type: 'string' },
      guests: { type: 'number' },
      nights: { type: 'number' },
      lines: { type: 'array', items: LineSchema },
      total: { type: 'number' },
      cancellationPolicy: { type: 'string' },
      houseRules: HouseRulesSchema,
      validUntil: { type: 'string' },
      code: {
        type: ['string', 'null'],
        description: 'The promotion code (in capitals) whose discount the quote applied, or null',
      },
    },
  },
  401: RefusedSchema,
  403: RefusedSchema,
  404: { ...RefusedSchema, description: 'No quote the caller asked for has that id' },
} as const;
