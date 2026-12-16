/**
 * An administrator acting as an account (ADR 125): the shapes only, the values are the domain's to refuse (a reason's length, an
 * account that is not found, an administrator without two-factor authentication).
 */
const RefusedSchema = {
  type: 'object',
  properties: { error: { type: 'string' }, message: { type: 'string' } },
} as const;

export const StartActingAsBodySchema = {
  type: 'object',
  required: ['accountId', 'reason'],
  properties: { accountId: { type: 'string' }, reason: { type: 'string' } },
} as const;

/** Answered at once: the session, the token that acts as the account until `endsAt`, or the rule that refused it, by name. */
export const StartActingAsResSchema = {
  201: {
    description: 'The session is open: every request made with `token` is the account’s until `endsAt`',
    type: 'object',
    required: ['id', 'token', 'accountId', 'endsAt'],
    properties: {
      id: { type: 'string' },
      token: { type: 'string' },
      accountId: { type: 'string' },
      endsAt: { type: 'string', format: 'date-time' },
    },
  },
  202: {
    description: 'Not ended within the deadline: the outcome is followed at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
  401: RefusedSchema,
  403: RefusedSchema,
  404: RefusedSchema,
  422: RefusedSchema,
} as const;

export const ActingSessionParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

/** Answered at once: the session and when it ended; its token proves nothing from then on. */
export const EndActingAsResSchema = {
  200: {
    type: 'object',
    required: ['id', 'endedAt'],
    properties: { id: { type: 'string' }, endedAt: { type: 'string', format: 'date-time' } },
  },
  202: StartActingAsResSchema[202],
  401: RefusedSchema,
  403: RefusedSchema,
  404: RefusedSchema,
  422: RefusedSchema,
} as const;

export const GetActingSessionResSchema = {
  200: {
    type: 'object',
    required: ['id', 'accountId', 'accountEmail', 'reason', 'startedAt', 'endsAt'],
    properties: {
      id: { type: 'string' },
      accountId: { type: 'string' },
      accountEmail: { type: ['string', 'null'] },
      reason: { type: 'string' },
      startedAt: { type: 'string', format: 'date-time' },
      endsAt: { type: 'string', format: 'date-time' },
    },
  },
  401: RefusedSchema,
  403: RefusedSchema,
  404: RefusedSchema,
} as const;

export const FindAccountByEmailQuerySchema = {
  type: 'object',
  required: ['email'],
  properties: { email: { type: 'string' } },
} as const;

export const FindAccountByEmailResSchema = {
  200: {
    type: 'object',
    required: ['id', 'email', 'roles', 'twoFactor', 'suspended', 'digest'],
    properties: {
      id: { type: 'string' },
      email: { type: 'string' },
      roles: { type: 'array', items: { type: 'string', enum: ['traveller', 'host'] } },
      twoFactor: { type: 'boolean', description: 'Whether two-factor authentication is on' },
      suspended: { type: 'boolean' },
      digest: {
        type: 'string',
        description: 'What an approval to act as the account is bound to (ADR 158): asked with request_approval',
      },
    },
  },
  401: RefusedSchema,
  403: RefusedSchema,
  404: RefusedSchema,
} as const;
