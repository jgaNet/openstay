/** The report to read, by the id Messaging answered. */
export const GetReportParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

/** A report as an administrator reads it: `kind` says what it is of; a message report names its message, a review report its review. */
export const GetReportResSchema = {
  200: {
    type: 'object',
    required: ['id', 'kind', 'reporterId', 'reason', 'reportedAt', 'status'],
    properties: {
      id: { type: 'string' },
      kind: { type: 'string', enum: ['message', 'review'] },
      messageId: { type: 'string' },
      reviewId: { type: 'string' },
      reviewKind: { type: 'string', enum: ['stay', 'guest'] },
      bookingId: { type: 'string' },
      reporterId: { type: 'string' },
      reason: { type: 'string' },
      reportedAt: { type: 'string' },
      status: { type: 'string' },
    },
  },
} as const;

/** The shape only: a reason is one of the list and the details at most 1,000 characters, which the report refuses (API-BODY-SHAPE). */
export const ReportListingBodySchema = {
  type: 'object',
  required: ['reason'],
  properties: { reason: { type: 'string' }, details: { type: 'string' } },
} as const;

/** The report's id, once the operation has run; a refusal is named by the rule that refused it. */
export const ReportListingResSchema = {
  201: {
    type: 'object',
    required: ['id'],
    properties: { id: { type: 'string' } },
  },
  401: { type: 'object', properties: { message: { type: 'string' } } },
  404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
  422: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
  409: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
} as const;
