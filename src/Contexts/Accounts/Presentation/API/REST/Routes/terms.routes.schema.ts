/** The terms (request 98): the shapes only; whether a version is well formed, or the text, is the domain's to refuse. */
export const TermsParamsSchema = {
  type: 'object',
  required: ['version'],
  properties: { version: { type: 'string' } },
} as const;

export const PublishTermsBodySchema = {
  type: 'object',
  required: ['version', 'text'],
  properties: { version: { type: 'string' }, text: { type: 'string' } },
} as const;

export const AcceptTermsBodySchema = {
  type: 'object',
  required: ['version'],
  properties: { version: { type: 'string' } },
} as const;

const TermsRefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

/** A version of the terms as anyone reads it (request 98). */
export const TermsResSchema = {
  200: {
    type: 'object',
    required: ['version', 'text', 'publishedAt'],
    properties: {
      version: { type: 'string' },
      text: { type: 'string' },
      publishedAt: { type: 'string' },
    },
  },
  404: TermsRefusedSchema,
} as const;
