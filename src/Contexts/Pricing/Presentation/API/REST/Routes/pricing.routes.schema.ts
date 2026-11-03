// The shapes only: which values are allowed (the guests the price includes, the fee) is the domain's to refuse,
// behind the 202, as the operation's ERROR (API-BODY-SHAPE).

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

export const ListingParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

/** A command is accepted with its operation id; its outcome is read at /operations. */
export const AcceptedResSchema = {
  202: {
    description: 'Accepted: the outcome is read at GET /v1/operations/:operationId',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string', format: 'uuid' } },
  },
  400: RefusedSchema,
} as const;

/** The fee per extra guest as the host gives it. */
export const ExtraGuestsBodySchema = {
  type: 'object',
  required: ['fromGuests', 'perGuestPerNight'],
  properties: {
    fromGuests: { type: 'number' },
    perGuestPerNight: { type: 'number' },
  },
} as const;

/** The last-minute discount as the host gives it. */
export const LastMinuteBodySchema = {
  type: 'object',
  required: ['withinDays', 'percent'],
  properties: {
    withinDays: { type: 'number' },
    percent: { type: 'number' },
  },
} as const;
