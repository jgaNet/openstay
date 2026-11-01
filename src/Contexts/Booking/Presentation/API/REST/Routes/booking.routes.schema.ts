// Shapes only (API-BODY-SHAPE): whether the quote is the caller's and still valid is the domain's.
export const BookBodySchema = {
  type: 'object',
  required: ['quoteId'],
  properties: { quoteId: { type: 'string' } },
} as const;

export const BookingParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' }, type: { type: 'string' } },
} as const;

const BookingSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    listingId: { type: 'string' },
    travellerId: { type: 'string' },
    hostId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'number' },
    lines: {
      type: 'array',
      items: {
        type: 'object',
        properties: { label: { type: 'string' }, for: { type: 'string' }, amount: { type: 'number' } },
      },
    },
    total: { type: 'number' },
    cancellationPolicy: { type: 'string' },
    status: { type: 'string' },
    expiresAt: { type: 'string' },
    cancellation: {
      type: 'object',
      properties: { by: { type: 'string' }, at: { type: 'string' }, refundable: { type: 'number' } },
    },
    refund: { type: 'object', properties: { amount: { type: 'number' }, status: { type: 'string' } } },
    contact: { type: ['object', 'null'], properties: { email: { type: 'string' } } },
  },
} as const;

export const BookCommandResSchema = {
  202: { type: 'object', properties: { operationId: { type: 'string' } } },
  400: RefusedSchema,
} as const;

export const GetBookingResSchema = { 200: BookingSchema, 401: RefusedSchema, 404: RefusedSchema } as const;

export const GetBookingHistoryResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      properties: { status: { type: 'string' }, by: { type: ['string', 'null'] }, at: { type: 'string' } },
    },
  },
  401: RefusedSchema,
  404: RefusedSchema,
} as const;

export const ListBookingsResSchema = {
  200: { type: 'array', items: BookingSchema },
  401: RefusedSchema,
  404: RefusedSchema,
} as const;
