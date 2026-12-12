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
    children: {
      type: 'number',
      description:
        'How many of the guests are children, younger than the age the city exempts; 0 when none (feature 91)',
    },
    sleepers: {
      type: 'number',
      description:
        'At an event venue, how many of the people received sleep there; 0 when none. The tourist tax is owed for them',
    },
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

/** The price of one night of the stay before any discount: the nights add up to the nights line. */
export const NightlyPriceSchema = {
  type: 'object',
  required: ['date', 'price'],
  properties: {
    date: { type: 'string', description: 'The night, YYYY-MM-DD' },
    price: { type: 'number', description: 'The price of the night, in cents' },
  },
} as const;

/** A quote in the caller's list: its stay and total, when it stops being valid, and whether it is still valid (ADR 28). */
const MyQuoteSchema = {
  type: 'object',
  required: ['id', 'listingId', 'checkIn', 'checkOut', 'guests', 'total', 'currency', 'validUntil', 'valid'],
  properties: {
    id: { type: 'string' },
    listingId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'number' },
    children: { type: 'number' },
    total: { type: 'number' },
    currency: { type: 'string' },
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
      'nightlyPrices',
      'total',
      'currency',
      'cancellationPolicy',
      'houseRules',
      'validUntil',
      'digest',
    ],
    properties: {
      id: { type: 'string' },
      listingId: { type: 'string' },
      checkIn: { type: 'string' },
      checkOut: { type: 'string' },
      guests: { type: 'number' },
      children: { type: 'number' },
      nights: { type: 'number' },
      lines: { type: 'array', items: LineSchema },
      nightlyPrices: {
        type: 'array',
        items: NightlyPriceSchema,
        description: 'The price of each night, in date order, before any discount: they add up to the nights line',
      },
      total: { type: 'number' },
      currency: { type: 'string' },
      cancellationPolicy: { type: 'string' },
      houseRules: HouseRulesSchema,
      validUntil: { type: 'string' },
      code: {
        type: ['string', 'null'],
        description: 'The promotion code (in capitals) whose discount the quote applied, or null',
      },
      digest: {
        type: 'string',
        description:
          'What binds an approval to this quote (ADR 100): a SHA-256 of its binding content, to request an approval with',
      },
      indicative: {
        type: 'object',
        description:
          'The total in the display currency asked, at the rates of the moment; absent when none is asked or no rate applies (feature 88)',
        required: ['currency', 'total', 'rate'],
        properties: {
          currency: { type: 'string', enum: ['CHF', 'EUR', 'GBP', 'JPY'] },
          total: { type: 'number' },
          rate: { type: 'number' },
        },
      },
    },
  },
  401: RefusedSchema,
  403: RefusedSchema,
  404: { ...RefusedSchema, description: 'No quote the caller asked for has that id' },
} as const;

/** The stay a price is asked for: text, the domain reads it (API-BODY-SHAPE); the counts are read as numbers by the controller. */
export const StayPriceQuerySchema = {
  type: 'object',
  required: ['checkIn', 'checkOut', 'guests'],
  properties: {
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'string' },
    children: { type: 'string', description: 'How many of the guests are children; 0 when absent' },
    sleepers: {
      type: 'string',
      description: 'At an event venue, how many of the people received sleep; 0 when absent',
    },
    code: { type: 'string', description: 'A promotion code of the listing' },
  },
} as const;

const PriceRefusedSchema = {
  type: 'object',
  required: ['message'],
  properties: {
    error: { type: 'string', description: 'The name of the rule that refused' },
    message: { type: 'string' },
  },
} as const;

/** What a stay would cost, read by anyone and kept by nobody (ADR 102): a quote's figures at `at`, without a quote. */
export const GetStayPriceResSchema = {
  200: {
    type: 'object',
    required: [
      'listingId',
      'checkIn',
      'checkOut',
      'guests',
      'children',
      'nights',
      'lines',
      'nightlyPrices',
      'total',
      'currency',
      'cancellationPolicy',
      'houseRules',
      'code',
      'at',
    ],
    properties: {
      listingId: { type: 'string' },
      checkIn: { type: 'string' },
      checkOut: { type: 'string' },
      guests: { type: 'number' },
      children: { type: 'number' },
      nights: { type: 'number' },
      lines: { type: 'array', items: LineSchema },
      nightlyPrices: { type: 'array', items: NightlyPriceSchema },
      total: { type: 'number' },
      currency: { type: 'string' },
      cancellationPolicy: { type: 'string' },
      houseRules: HouseRulesSchema,
      code: { type: ['string', 'null'] },
      at: { type: 'string', description: 'The instant the price was read at; nothing is held past it' },
    },
  },
  400: {
    ...PriceRefusedSchema,
    description: 'A stay the listing does not take, or that makes no sense; error names the rule',
  },
  404: { ...PriceRefusedSchema, description: 'No listing has that id' },
} as const;
