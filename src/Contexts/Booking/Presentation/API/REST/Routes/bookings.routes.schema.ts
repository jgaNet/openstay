/** The body is checked for its shape only: a quote id missing or not text is a 400. Whether the quote can be booked is the domain's. */
export const BookStayBodySchema = {
  type: 'object',
  required: ['quoteId'],
  properties: { quoteId: { type: 'string' } },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

export const BookStayResSchema = {
  202: {
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
    description: 'Accepted: the booking id is the operation result',
  },
  401: RefusedSchema,
} as const;

/** A cancellation is accepted at once; the outcome is followed at GET /v1/operations/{operationId}. */
export const CancelBookingResSchema = {
  202: {
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
  },
  401: RefusedSchema,
} as const;

/** A host's decision on a request: accepted at once; the outcome is followed at GET /v1/operations/{operationId}. */
export const DecideBookingRequestResSchema = {
  202: {
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
  },
  401: RefusedSchema,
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

const BookingSchema = {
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
    'cancellationPolicy',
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
    lines: { type: 'array', items: LineSchema },
    total: { type: 'number' },
    cancellationPolicy: { type: 'string' },
    status: { type: 'string', enum: ['requested', 'confirmed', 'declined', 'expired', 'cancelled'] },
    expiresAt: { type: 'string', description: 'Only a request waiting for its host has one' },
    cancellation: {
      type: 'object',
      required: ['by', 'at', 'refundable'],
      properties: {
        by: { type: 'string', enum: ['traveller', 'host'], description: 'Who cancelled the booking' },
        at: { type: 'string', description: 'When it was cancelled, an ISO instant' },
        refundable: { type: 'number', description: 'What the cancellation owes back, in cents' },
      },
      description: 'Only a cancelled booking has one',
    },
    refund: {
      type: 'object',
      required: ['amount', 'status'],
      properties: {
        amount: { type: 'number', description: 'What is owed back, in cents' },
        status: { type: 'string', enum: ['owed'], description: 'Owed, never refunded: nothing has been paid yet' },
      },
      description: 'Only a cancelled booking has one',
    },
  },
} as const;

export const GetBookingResSchema = {
  200: BookingSchema,
  401: RefusedSchema,
  403: RefusedSchema,
  404: { ...RefusedSchema, description: 'No booking the caller may read has that id' },
} as const;

export const ListBookingsResSchema = {
  200: { type: 'array', items: BookingSchema },
  401: RefusedSchema,
  403: RefusedSchema,
  404: { ...RefusedSchema, description: 'No listing of the caller has that id' },
} as const;
