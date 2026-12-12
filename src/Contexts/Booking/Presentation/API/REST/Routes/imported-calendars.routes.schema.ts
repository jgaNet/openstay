/**
 * The body is checked for its shape only: a list of texts. How many, and whether each is an http:// or https:// address, is
 * the domain's to refuse, as the operation's error (feature 96).
 */
export const LinkOutsideCalendarsBodySchema = {
  type: 'object',
  required: ['urls'],
  properties: { urls: { type: 'array', items: { type: 'string' } } },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

export const LinkOutsideCalendarsResSchema = {
  202: {
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
  },
  401: RefusedSchema,
} as const;

export const GetImportedCalendarsResSchema = {
  200: {
    type: 'array',
    description:
      'The outside calendars, in the order given; each time is null until it happens, and the reason its last fetch failed is null once one reads it',
    items: {
      type: 'object',
      required: ['url', 'lastAttemptAt', 'lastSyncAt', 'reason'],
      properties: {
        url: { type: 'string' },
        lastAttemptAt: { type: ['string', 'null'] },
        lastSyncAt: { type: ['string', 'null'] },
        reason: {
          type: ['string', 'null'],
          enum: ['unreachable', 'notACalendar', null],
          description:
            'Why the last fetch failed: unreachable (no answer, or not a success), notACalendar (an answer that is not an iCalendar file)',
        },
      },
    },
  },
  401: RefusedSchema,
  404: { ...RefusedSchema, description: 'No listing the caller can read has that id' },
} as const;
