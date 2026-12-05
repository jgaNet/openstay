/** The token the authorization server issued, as the proof of who asks to be linked (ADR 103). Its shape only: what it proves is the domain's. */
export const LinkSubjectBodySchema = {
  type: 'object',
  required: ['token'],
  properties: { token: { type: 'string' } },
  additionalProperties: false,
} as const;

/** Linked at once: the link's id and the account the subject now calls as; a refusal is named by its rule (UnknownSubject, AccountEmailNotVerified). */
export const LinkSubjectResSchema = {
  201: {
    type: 'object',
    required: ['id', 'accountId'],
    properties: { id: { type: 'string' }, accountId: { type: 'string' } },
  },
  401: {
    type: 'object',
    required: ['error', 'message'],
    properties: { error: { type: 'string' }, message: { type: 'string' } },
  },
  403: {
    type: 'object',
    required: ['error', 'message'],
    properties: { error: { type: 'string' }, message: { type: 'string' } },
  },
  422: {
    type: 'object',
    required: ['error', 'message'],
    properties: { error: { type: 'string' }, message: { type: 'string' } },
  },
} as const;

export const LinkParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

export const UnlinkSubjectResSchema = {
  202: {
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

export const GetMyLinksResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['id', 'issuer', 'subject', 'linkedAt'],
      properties: {
        id: { type: 'string' },
        issuer: { type: 'string' },
        subject: { type: 'string' },
        linkedAt: { type: 'string' },
      },
    },
  },
} as const;
