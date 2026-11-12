/**
 * The bodies are checked for their shape only: a field missing or of the wrong type is a 400. Which
 * values are allowed (an email's format, a password's length, the roles) is the domain's to refuse.
 */
export const SignUpBodySchema = {
  type: 'object',
  required: ['email', 'password', 'roles'],
  properties: {
    email: { type: 'string' },
    password: { type: 'string' },
    roles: { type: 'array', items: { type: 'string' } },
  },
} as const;

export const SignInBodySchema = {
  type: 'object',
  required: ['email', 'password'],
  properties: {
    email: { type: 'string' },
    password: { type: 'string' },
  },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

/** A closing is accepted at once; its outcome is followed at the operation (request 50). */
export const CloseAccountResSchema = {
  202: {
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

/** The verification's bodies: the code given back, and the new address. Their values are the domain's to refuse (request 76). */
export const VerifyEmailBodySchema = {
  type: 'object',
  required: ['code'],
  properties: { code: { type: 'string' } },
} as const;

export const ChangeEmailBodySchema = {
  type: 'object',
  required: ['email'],
  properties: { email: { type: 'string' } },
} as const;

/** The three email commands are accepted at once; their outcome is followed at the operation (request 76). */
export const EmailCommandResSchema = {
  202: {
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

export const SignUpResSchema = {
  202: {
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

export const SignInResSchema = {
  200: {
    type: 'object',
    required: ['token'],
    properties: { token: { type: 'string' } },
  },
  401: RefusedSchema,
} as const;

export const GetMyAccountResSchema = {
  200: {
    type: 'object',
    required: ['id', 'email', 'roles', 'emailVerified'],
    properties: {
      id: { type: 'string' },
      email: { type: 'string' },
      roles: { type: 'array', items: { type: 'string', enum: ['traveller', 'host'] } },
      emailVerified: { type: 'boolean' },
    },
  },
  401: RefusedSchema,
  403: RefusedSchema,
  404: RefusedSchema,
} as const;

const ExportListSchema = { type: 'array', items: { type: 'object', additionalProperties: true } } as const;

/** The export: the account, and what each context holds about it. The items are those the contexts' read models give (ADR 51). */
export const ExportMyDataResSchema = {
  200: {
    type: 'object',
    required: ['account', 'bookings', 'quotes', 'holds', 'favourites', 'receipts'],
    properties: {
      account: {
        type: 'object',
        required: ['id', 'email', 'roles'],
        properties: {
          id: { type: 'string' },
          email: { type: 'string' },
          roles: { type: 'array', items: { type: 'string', enum: ['traveller', 'host'] } },
        },
      },
      bookings: ExportListSchema,
      quotes: ExportListSchema,
      holds: ExportListSchema,
      favourites: ExportListSchema,
      receipts: ExportListSchema,
    },
  },
  401: RefusedSchema,
  403: RefusedSchema,
  404: RefusedSchema,
} as const;
