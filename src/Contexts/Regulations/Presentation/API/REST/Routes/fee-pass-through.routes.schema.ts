/** A refusal, named by the rule that refused it (request 1): `error` is the rule's name, `message` says why in words. */
const RefusedSchema = {
  type: 'object',
  required: ['error', 'message'],
  properties: { error: { type: 'string' }, message: { type: 'string' } },
} as const;

const UnauthenticatedSchema = {
  type: 'object',
  required: ['message'],
  properties: { message: { type: 'string' } },
} as const;

/**
 * The body an administrator sends to set the countries. Its shape only is checked here: a list of strings. Whether a string is a country
 * Port Ouvert lists is the domain's to refuse (API-BODY-SHAPE).
 */
export const SetFeePassThroughBodySchema = {
  type: 'object',
  required: ['countries'],
  properties: { countries: { type: 'array', items: { type: 'string' } } },
} as const;

const CountriesSchema = {
  type: 'object',
  required: ['countries'],
  properties: { countries: { type: 'array', items: { type: 'string' } } },
} as const;

export const SetFeePassThroughResSchema = {
  200: CountriesSchema,
  401: UnauthenticatedSchema,
  403: RefusedSchema,
  422: RefusedSchema,
} as const;

export const GetFeePassThroughResSchema = {
  200: CountriesSchema,
  401: UnauthenticatedSchema,
  403: RefusedSchema,
  422: RefusedSchema,
} as const;
