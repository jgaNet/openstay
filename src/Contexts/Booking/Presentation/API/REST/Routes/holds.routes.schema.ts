/**
 * The body is checked for its shape only: a field missing or of the wrong type is a 400. Whether the nights can be
 * held (a stay a quote would give, nights free, fewer than three holds running) is the domain's to refuse, as the
 * operation's error.
 */
export const HoldBodySchema = {
  type: 'object',
  required: ['listingId', 'checkIn', 'checkOut', 'guests'],
  properties: {
    listingId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'number' },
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

export const HoldNightsResSchema = {
  202: { ...AcceptedSchema, description: 'Accepted: the hold id is the operation result' },
  401: RefusedSchema,
} as const;

export const ReleaseHoldResSchema = {
  202: { ...AcceptedSchema, description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}' },
  401: RefusedSchema,
} as const;

export const MyHoldsResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['id', 'listingId', 'checkIn', 'checkOut', 'guests', 'expiresAt'],
      properties: {
        id: { type: 'string' },
        listingId: { type: 'string' },
        checkIn: { type: 'string' },
        checkOut: { type: 'string' },
        guests: { type: 'number' },
        expiresAt: { type: 'string' },
      },
    },
  },
  401: RefusedSchema,
} as const;
