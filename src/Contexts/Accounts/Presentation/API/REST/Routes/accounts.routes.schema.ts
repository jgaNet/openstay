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
    required: ['id', 'email', 'roles'],
    properties: {
      id: { type: 'string' },
      email: { type: 'string' },
      roles: { type: 'array', items: { type: 'string', enum: ['traveller', 'host'] } },
    },
  },
  401: RefusedSchema,
  403: RefusedSchema,
  404: RefusedSchema,
} as const;
