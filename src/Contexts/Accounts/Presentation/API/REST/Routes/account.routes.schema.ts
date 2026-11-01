// Shapes only (API-BODY-SHAPE): which values are allowed is the domain's to decide.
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
  202: { type: 'object', properties: { operationId: { type: 'string' } } },
  400: RefusedSchema,
} as const;

export const SignInResSchema = {
  200: { type: 'object', properties: { token: { type: 'string' } } },
  400: RefusedSchema,
  401: RefusedSchema,
} as const;

export const GetMyAccountResSchema = {
  200: {
    type: 'object',
    properties: {
      id: { type: 'string' },
      email: { type: 'string' },
      roles: { type: 'array', items: { type: 'string' } },
    },
  },
  401: RefusedSchema,
  404: RefusedSchema,
} as const;
