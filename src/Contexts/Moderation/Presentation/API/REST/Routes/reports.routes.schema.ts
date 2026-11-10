/** The report to read, by the id Messaging answered. */
export const GetReportParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

/** A report as an administrator reads it. */
export const GetReportResSchema = {
  200: {
    type: 'object',
    required: ['id', 'messageId', 'reporterId', 'reason', 'reportedAt', 'status'],
    properties: {
      id: { type: 'string' },
      messageId: { type: 'string' },
      reporterId: { type: 'string' },
      reason: { type: 'string' },
      reportedAt: { type: 'string' },
      status: { type: 'string' },
    },
  },
} as const;
