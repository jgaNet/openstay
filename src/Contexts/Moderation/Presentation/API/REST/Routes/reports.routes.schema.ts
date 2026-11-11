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
