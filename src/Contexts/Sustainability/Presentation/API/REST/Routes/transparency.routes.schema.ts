/** A refusal, named by the rule that refused it (request 1): `error` is the rule's name, `message` says why in words. */
export const RefusedSchema = {
  type: 'object',
  required: ['error', 'message'],
  properties: { error: { type: 'string' }, message: { type: 'string' } },
} as const;

/** The body an administrator sends to enter a month's running costs. Its shape only is checked here; whether the amount is allowed is the domain's (API-BODY-SHAPE). */
export const SetRunningCostsBodySchema = {
  type: 'object',
  required: ['amount'],
  properties: { amount: { type: 'number' } },
} as const;

export const SetRunningCostsResSchema = {
  200: {
    type: 'object',
    required: ['month', 'amount'],
    properties: { month: { type: 'string' }, amount: { type: 'integer' } },
  },
  401: { type: 'object', required: ['message'], properties: { message: { type: 'string' } } },
  403: RefusedSchema,
  422: RefusedSchema,
} as const;

export const GetTransparencyQuerySchema = {
  type: 'object',
  required: ['month'],
  properties: { month: { type: 'string' } },
} as const;

/** A month's figures: money in cents, counts, and the cost per booking, `null` in a month with no booking (feature 82). */
export const GetTransparencyResSchema = {
  200: {
    type: 'object',
    required: ['month', 'bookings', 'providerFees', 'otherProviderFees', 'donations', 'runningCosts', 'costPerBooking'],
    properties: {
      month: { type: 'string' },
      bookings: { type: 'integer' },
      providerFees: { type: 'integer' },
      otherProviderFees: {
        type: 'array',
        items: {
          type: 'object',
          required: ['currency', 'amount'],
          properties: { currency: { type: 'string' }, amount: { type: 'integer' } },
        },
      },
      donations: { type: 'integer' },
      runningCosts: { type: 'integer' },
      costPerBooking: { type: ['integer', 'null'] },
    },
  },
  400: RefusedSchema,
} as const;
