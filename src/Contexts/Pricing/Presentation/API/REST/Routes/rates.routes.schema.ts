/** A refusal, named by the rule that refused it (request 1): `error` is the rule's name, `message` says why in words. */
const RefusedSchema = {
  type: 'object',
  required: ['error', 'message'],
  properties: { error: { type: 'string' }, message: { type: 'string' } },
} as const;

/** The exchange rates: the base, always the euro, and how much of each rated currency one euro buys, `{}` until they are set. */
export const ExchangeRatesSchema = {
  type: 'object',
  required: ['base', 'rates'],
  properties: {
    base: { type: 'string', enum: ['EUR'] },
    rates: {
      type: 'object',
      properties: { GBP: { type: 'number' }, CHF: { type: 'number' }, JPY: { type: 'number' } },
    },
  },
} as const;

/**
 * The body an administrator sends to set the rates. Its shape only is checked here: a base and a rates object, a rate a number. Whether
 * the base is the euro, whether a rate is for another currency and whether a rate is above 0 with six decimals at most, is the domain's
 * to refuse (API-BODY-SHAPE).
 */
export const SetRatesBodySchema = {
  type: 'object',
  required: ['base', 'rates'],
  properties: {
    base: { type: 'string' },
    rates: {
      type: 'object',
      properties: { GBP: { type: 'number' }, CHF: { type: 'number' }, JPY: { type: 'number' } },
    },
  },
} as const;

export const SetRatesResSchema = {
  200: ExchangeRatesSchema,
  401: { type: 'object', required: ['message'], properties: { message: { type: 'string' } } },
  403: RefusedSchema,
  422: RefusedSchema,
} as const;

export const GetRatesResSchema = {
  200: ExchangeRatesSchema,
} as const;
