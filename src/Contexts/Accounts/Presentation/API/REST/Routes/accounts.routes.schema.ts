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
    language: { type: 'string' },
  },
} as const;

/** The language the account reads its notices in: a tag, whose shape is the domain's to refuse (feature 86). */
export const SetLanguageBodySchema = {
  type: 'object',
  required: ['language'],
  properties: { language: { type: 'string' } },
} as const;

/** Signing in: the email and the password, and with two-factor sign-in on, a code or a recovery code. Which one is valid is the domain's. */
export const SignInBodySchema = {
  type: 'object',
  required: ['email', 'password'],
  properties: {
    email: { type: 'string' },
    password: { type: 'string' },
    code: { type: 'string' },
    recoveryCode: { type: 'string' },
  },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

/** A refused sign-in is named by its rule; a missing second proof answers `twoFactorRequired` (request 77). */
const SignInRefusedSchema = {
  type: 'object',
  properties: {
    error: { type: 'string' },
    message: { type: 'string' },
    twoFactorRequired: { type: 'boolean' },
  },
} as const;

/** The two-factor bodies: a code for confirming, and a code or a recovery code for turning it off. Which values are valid is the domain's. */
export const ConfirmTwoFactorBodySchema = {
  type: 'object',
  required: ['code'],
  properties: { code: { type: 'string' } },
} as const;

export const DisableTwoFactorBodySchema = {
  type: 'object',
  properties: { code: { type: 'string' }, recoveryCode: { type: 'string' } },
} as const;

/** Asking for a secret: answered at once as `{ secret }`, or followed at the operation when the deadline passes (request 77). */
export const StartTwoFactorResSchema = {
  200: {
    type: 'object',
    required: ['secret'],
    properties: { secret: { type: 'string' } },
  },
  202: {
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

/** Confirming: answered at once as the ten recovery codes, `{ recoveryCodes }` (request 77). */
export const ConfirmTwoFactorResSchema = {
  200: {
    type: 'object',
    required: ['recoveryCodes'],
    properties: { recoveryCodes: { type: 'array', items: { type: 'string' } } },
  },
  202: {
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

/** Turning it off: answered at once with no body (request 77). */
export const DisableTwoFactorResSchema = {
  202: {
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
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

/** Anyone asks for a link to set a new password: the email, whose format is the domain's to refuse (ADR 128). */
export const RequestPasswordResetBodySchema = {
  type: 'object',
  required: ['email'],
  properties: { email: { type: 'string' } },
} as const;

/** The new password, set through the link: the account and the token the link carries, and the password (ADR 128). */
export const ResetPasswordBodySchema = {
  type: 'object',
  required: ['accountId', 'token', 'password'],
  properties: { accountId: { type: 'string' }, token: { type: 'string' }, password: { type: 'string' } },
} as const;

/** Both password commands are accepted at once; their outcome is followed at the operation (ADR 128). */
export const PasswordCommandResSchema = {
  202: {
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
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
  401: SignInRefusedSchema,
} as const;

export const GetMyAccountResSchema = {
  200: {
    type: 'object',
    required: ['id', 'email', 'roles', 'emailVerified', 'twoFactor', 'language'],
    properties: {
      id: { type: 'string' },
      email: { type: 'string' },
      roles: { type: 'array', items: { type: 'string', enum: ['traveller', 'host'] } },
      emailVerified: { type: 'boolean' },
      twoFactor: { type: 'boolean' },
      language: { type: 'string' },
      termsAccepted: { type: ['string', 'null'] },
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
    required: ['account', 'bookings', 'quotes', 'holds', 'favourites', 'receipts', 'passport'],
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
      // The passport as it is kept, preferences included, or null (ADR 145).
      passport: { anyOf: [{ type: 'object', additionalProperties: true }, { type: 'null' }] },
    },
  },
  401: RefusedSchema,
  403: RefusedSchema,
  404: RefusedSchema,
} as const;
