// Shapes only (API-BODY-SHAPE): whether a date is a day, the guests a number the listing takes, is the domain's.
export const QuoteBodySchema = {
  type: 'object',
  required: ['listingId', 'checkIn', 'checkOut', 'guests'],
  properties: {
    listingId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'number' },
  },
} as const;

export const QuoteParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' }, type: { type: 'string' } },
} as const;

export const QuoteCommandResSchema = {
  202: { type: 'object', properties: { operationId: { type: 'string' } } },
  400: RefusedSchema,
} as const;

export const GetQuoteResSchema = {
  200: {
    type: 'object',
    properties: {
      id: { type: 'string' },
      listingId: { type: 'string' },
      checkIn: { type: 'string' },
      checkOut: { type: 'string' },
      guests: { type: 'number' },
      nights: { type: 'number' },
      lines: {
        type: 'array',
        items: {
          type: 'object',
          properties: { label: { type: 'string' }, for: { type: 'string' }, amount: { type: 'number' } },
        },
      },
      total: { type: 'number' },
      cancellationPolicy: { type: 'string' },
      validUntil: { type: 'string' },
    },
  },
  401: RefusedSchema,
  404: RefusedSchema,
} as const;
