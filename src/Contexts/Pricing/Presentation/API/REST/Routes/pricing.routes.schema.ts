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

/** The prices of many nights as the host gives them: the shapes only; how many, which dates and which prices are the domain's (feature 45). */
export const NightlyPricesBodySchema = {
  type: 'object',
  required: ['prices'],
  properties: {
    prices: {
      type: 'array',
      items: {
        type: 'object',
        required: ['date', 'nightlyPrice'],
        properties: {
          date: { type: 'string' },
          nightlyPrice: { type: 'number' },
        },
      },
    },
  },
} as const;

/** A promotion code as the host gives it: the shapes only; which text, percentage and uses are allowed is the domain's to refuse (feature 43). */
export const PromotionCodeBodySchema = {
  type: 'object',
  required: ['code', 'percent', 'uses'],
  properties: {
    code: { type: 'string' },
    percent: { type: 'number' },
    uses: { type: 'number' },
  },
} as const;

/** A promotion code as its host reads it, with the uses it has left. */
export const PromotionCodeListSchema = {
  200: {
    description: 'Success, the codes of the listing in the order they were created',
    type: 'array',
    items: {
      type: 'object',
      required: ['id', 'code', 'percent', 'uses', 'usesLeft'],
      properties: {
        id: { type: 'string' },
        code: { type: 'string' },
        percent: { type: 'number' },
        uses: { type: 'number' },
        usesLeft: { type: 'number' },
      },
    },
  },
  400: RefusedSchema,
  401: RefusedSchema,
  404: RefusedSchema,
} as const;
