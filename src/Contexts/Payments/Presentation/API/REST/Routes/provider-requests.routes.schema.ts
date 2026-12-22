/** A refusal, named by the rule that refused it (request 1): `error` is the rule's name, `message` says why in words. */
const RefusedSchema = {
  type: 'object',
  required: ['error', 'message'],
  properties: { error: { type: 'string' }, message: { type: 'string' } },
} as const;

const Unauthenticated = { type: 'object', required: ['message'], properties: { message: { type: 'string' } } } as const;

/** A request to the provider with no certain answer (ADR 206): its key, when it was sent, how often, and whether it is held. */
const InFlightSchema = {
  type: 'object',
  required: ['key', 'method', 'path', 'firstSentAt', 'lastSentAt', 'attempts', 'outcome', 'held'],
  properties: {
    key: { type: 'string' },
    method: { type: 'string' },
    path: { type: 'string' },
    firstSentAt: { type: 'string' },
    lastSentAt: { type: 'string' },
    attempts: { type: 'integer' },
    outcome: { type: 'string', enum: ['sending', 'ambiguous', 'held'] },
    held: { type: 'boolean' },
  },
} as const;

export const ProviderRequestsInFlightResSchema = {
  200: {
    type: 'object',
    required: ['requests'],
    properties: { requests: { type: 'array', items: InFlightSchema } },
  },
  401: Unauthenticated,
  403: RefusedSchema,
} as const;

export const ReleaseProviderRequestParamsSchema = {
  type: 'object',
  required: ['key'],
  properties: { key: { type: 'string' } },
} as const;

export const ReleaseProviderRequestResSchema = {
  200: {
    type: 'object',
    required: ['key', 'released'],
    properties: { key: { type: 'string' }, released: { type: 'boolean' } },
  },
  401: Unauthenticated,
  403: RefusedSchema,
  404: RefusedSchema,
  422: RefusedSchema,
} as const;
