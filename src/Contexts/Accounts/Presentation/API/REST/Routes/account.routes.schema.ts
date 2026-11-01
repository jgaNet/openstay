// The shapes of the bodies, by type and by required fields only: whether a value is allowed (an
// email, a length, a role) is the domain's to refuse, with its own name, not the schema's.

export const SignUpBodySchema = {
  type: 'object',
  required: ['email', 'password', 'roles'],
  properties: {
    email: { type: 'string' },
    password: { type: 'string' },
    roles: { type: 'array', items: { type: 'string' } },
  },
};

export const SignInBodySchema = {
  type: 'object',
  required: ['email', 'password'],
  properties: {
    email: { type: 'string' },
    password: { type: 'string' },
  },
};

export const IdResSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
};

export const TokenResSchema = {
  type: 'object',
  required: ['token'],
  properties: { token: { type: 'string' } },
};

export const AccountResSchema = {
  type: 'object',
  required: ['id', 'email', 'roles'],
  properties: {
    id: { type: 'string' },
    email: { type: 'string' },
    roles: { type: 'array', items: { type: 'string' } },
  },
};
