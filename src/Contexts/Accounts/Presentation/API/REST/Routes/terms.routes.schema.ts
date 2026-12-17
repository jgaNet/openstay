/** The terms (request 98): the shapes only; whether a version is well formed, or the text, is the domain's to refuse. */
export const TermsParamsSchema = {
  type: 'object',
  required: ['version'],
  properties: { version: { type: 'string' } },
} as const;

/**
 * `effectiveAt` is when the version takes effect, an ISO 8601 date or instant; left out, as early as the notice allows (terms, article
 * 4.2): at once for the first version, fifteen days after its publication for any other. An important change for the professional hosts
 * is announced thirty days ahead (regulation (EU) 2019/1150, article 3): that is the administrator's choice of date, given here.
 */
export const PublishTermsBodySchema = {
  type: 'object',
  required: ['version', 'text'],
  properties: {
    version: { type: 'string' },
    text: { type: 'string' },
    effectiveAt: {
      type: 'string',
      description:
        'When the version takes effect, an ISO 8601 date or instant. Left out: at once for the first version, 15 days after its ' +
        'publication for any other, the shortest notice allowed (TermsNoticeTooShort refuses an earlier one). An important change ' +
        'for the professional hosts is announced 30 days ahead: give that date.',
    },
  },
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

const TermsProperties = {
  version: { type: 'string' },
  text: { type: 'string' },
  publishedAt: { type: 'string' },
  effectiveAt: { type: 'string', description: 'When the version takes effect, an ISO instant' },
} as const;

/** A version of the terms as anyone reads it by its name (request 98). */
export const TermsResSchema = {
  200: {
    type: 'object',
    required: ['version', 'text', 'publishedAt', 'effectiveAt'],
    properties: TermsProperties,
  },
  404: TermsRefusedSchema,
} as const;

/**
 * The version of the terms in force, and the next one announced (terms, article 4.2): its text is read at GET /terms/{version}. 404
 * while none is in force.
 */
export const CurrentTermsResSchema = {
  200: {
    type: 'object',
    required: ['version', 'text', 'publishedAt', 'effectiveAt', 'upcoming'],
    properties: {
      ...TermsProperties,
      upcoming: {
        type: ['object', 'null'],
        description: 'The next version announced, before it takes effect, or null',
        required: ['version', 'effectiveAt', 'publishedAt'],
        properties: {
          version: { type: 'string' },
          effectiveAt: { type: 'string' },
          publishedAt: { type: 'string' },
        },
      },
    },
  },
  404: TermsRefusedSchema,
} as const;
