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

/**
 * The shape only: the dates, and each stay's listing and guests. How many stays (one to ten), whether a listing is named twice, and
 * whether each can be held are the domain's to refuse, as the operation's error (the group-holds storm).
 */
export const HoldTogetherBodySchema = {
  type: 'object',
  required: ['checkIn', 'checkOut', 'stays'],
  properties: {
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    stays: {
      type: 'array',
      items: {
        type: 'object',
        required: ['listingId', 'guests'],
        properties: { listingId: { type: 'string' }, guests: { type: 'number' } },
      },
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

export const HoldNightsResSchema = {
  202: { ...AcceptedSchema, description: 'Accepted: the hold id is the operation result' },
  401: RefusedSchema,
} as const;

export const HoldNightsTogetherResSchema = {
  202: {
    ...AcceptedSchema,
    description: "Accepted: the operation's result is { groupId, holdIds }, the holds' ids in the order of the stays",
  },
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
      required: ['id', 'listingId', 'checkIn', 'checkOut', 'guests', 'expiresAt', 'groupId'],
      properties: {
        id: { type: 'string' },
        listingId: { type: 'string' },
        checkIn: { type: 'string' },
        checkOut: { type: 'string' },
        guests: { type: 'number' },
        expiresAt: { type: 'string' },
        groupId: {
          type: ['string', 'null'],
          description: 'The group the hold was placed in; null for a hold on its own',
        },
      },
    },
  },
  401: RefusedSchema,
} as const;
