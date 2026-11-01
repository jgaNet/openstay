// The shapes only: which values are allowed is the domain's to refuse, behind the 202 (API-BODY-SHAPE).

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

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

export const SignUpResSchema = {
  202: {
    description: 'Accepted: the outcome is read at GET /v1/operations/:operationId',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string', format: 'uuid' } },
  },
  400: RefusedSchema,
} as const;

export const SignInResSchema = {
  200: {
    description: 'Success',
    type: 'object',
    required: ['token'],
    properties: { token: { type: 'string' } },
  },
  400: RefusedSchema,
  401: RefusedSchema,
} as const;

export const MeResSchema = {
  200: {
    description: 'Success',
    type: 'object',
    required: ['id', 'email', 'roles'],
    properties: {
      id: { type: 'string' },
      email: { type: 'string' },
      roles: { type: 'array', items: { type: 'string' } },
    },
  },
  401: RefusedSchema,
  404: RefusedSchema,
} as const;
