/** A refusal, named by the rule that refused it (request 1): `error` is the rule's name, `message` says why in words. */
export const RefusedSchema = {
  type: 'object',
  required: ['error', 'message'],
  properties: { error: { type: 'string' }, message: { type: 'string' } },
} as const;

/** The rule a city has: whether a listing there must show a registration number, and the pattern it must match (`null` when none). */
export const CityRegistrationRuleSchema = {
  type: 'object',
  required: ['required', 'pattern'],
  properties: { required: { type: 'boolean' }, pattern: { type: ['string', 'null'] } },
} as const;

/**
 * The body an administrator sends to set a city's rule. Its shape only is checked here; whether the pattern is a regular expression, and
 * whether a rule that requires a number names one, is the domain's to refuse (API-BODY-SHAPE).
 */
export const SetCityRegistrationBodySchema = {
  type: 'object',
  required: ['required', 'pattern'],
  properties: { required: { type: 'boolean' }, pattern: { type: ['string', 'null'] } },
} as const;

export const SetCityRegistrationResSchema = {
  200: CityRegistrationRuleSchema,
  401: { type: 'object', required: ['message'], properties: { message: { type: 'string' } } },
  403: RefusedSchema,
  422: RefusedSchema,
} as const;

export const GetCityRegistrationResSchema = {
  200: CityRegistrationRuleSchema,
} as const;

/**
 * The body an administrator sends to set a city's tourist tax (feature 91): `kind`, and the amounts that kind takes. The shape only is
 * checked here: a kind takes its amount (`amount` for per-guest-night, `percent` and `capPerGuestNight` for percent), and whether those
 * values are allowed is the domain's to refuse (API-BODY-SHAPE).
 */
export const SetCityTouristTaxBodySchema = {
  type: 'object',
  required: ['kind'],
  properties: {
    from: { type: 'string' },
    kind: { type: 'string' },
    amount: { type: 'number' },
    percent: { type: 'number' },
    capPerGuestNight: { type: 'number' },
    childrenUnder: { type: ['number', 'null'] },
  },
  anyOf: [{ required: ['kind', 'amount'] }, { required: ['kind', 'percent', 'capPerGuestNight'] }],
} as const;

/** A city's tourist tax rule as the set answers it: `amount` for per-guest-night, `percent` and `capPerGuestNight` for percent. */
export const SetCityTouristTaxResSchema = {
  200: {
    type: ['object', 'null'],
    properties: {
      kind: { type: 'string' },
      amount: { type: 'number' },
      percent: { type: 'number' },
      capPerGuestNight: { type: 'number' },
      childrenUnder: { type: ['number', 'null'] },
    },
  },
  401: { type: 'object', required: ['message'], properties: { message: { type: 'string' } } },
  403: RefusedSchema,
  422: RefusedSchema,
} as const;

/** One of a city's tourist tax rules (feature 92, ADR 91): the day it starts, and what it charges, as the set answers it. */
export const CityTouristTaxRuleSchema = {
  type: 'object',
  required: ['from', 'kind', 'childrenUnder'],
  properties: {
    from: { type: 'string' },
    kind: { type: 'string' },
    amount: { type: 'number' },
    percent: { type: 'number' },
    capPerGuestNight: { type: 'number' },
    childrenUnder: { type: ['number', 'null'] },
  },
} as const;

/** A city's tourist tax rules, in the order of the day each starts on; `[]` for a city with none (feature 92, ADR 91). */
export const GetCityTouristTaxesResSchema = {
  200: { type: 'array', items: CityTouristTaxRuleSchema },
  401: { type: 'object', required: ['message'], properties: { message: { type: 'string' } } },
  403: RefusedSchema,
  422: RefusedSchema,
} as const;

/**
 * The body an administrator sends to set a city's night cap (feature 93, ADR 92): `nights`, or `null` to lift it. The shape only is checked
 * here; whether the number is a whole number from 1 to 365 is the domain's to refuse (API-BODY-SHAPE).
 */
export const SetCityNightCapBodySchema = {
  type: 'object',
  required: ['nights'],
  properties: { nights: { type: ['number', 'null'] } },
} as const;

/** A city's night cap: the most nights a listing there may be let in a calendar year, `null` when it has none (feature 93, ADR 92). */
export const CityNightCapSchema = {
  type: 'object',
  required: ['nights'],
  properties: { nights: { type: ['number', 'null'] } },
} as const;

export const SetCityNightCapResSchema = {
  200: CityNightCapSchema,
  401: { type: 'object', required: ['message'], properties: { message: { type: 'string' } } },
  403: RefusedSchema,
  422: RefusedSchema,
} as const;

export const GetCityNightCapResSchema = {
  200: CityNightCapSchema,
  401: { type: 'object', required: ['message'], properties: { message: { type: 'string' } } },
  403: RefusedSchema,
  422: RefusedSchema,
} as const;
