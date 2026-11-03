/** A range of days as a host asks for it: `from` the first day, `to` the day after the last (not included). Shape only; the domain refuses a range that makes no sense. */
export const GetMyStatementQuerySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: { from: { type: 'string' }, to: { type: 'string' } },
} as const;

/** A line of a statement: when the provider said it happened, what it was, of which booking, and the money in cents (ADR 39). */
export const GetMyStatementResSchema = {
  200: {
    type: 'object',
    required: ['lines', 'balance'],
    properties: {
      lines: {
        type: 'array',
        items: {
          type: 'object',
          required: ['at', 'type', 'bookingId', 'amount'],
          properties: {
            at: { type: 'string' },
            type: { type: 'string', enum: ['charge', 'fee', 'refund', 'payout', 'dispute'] },
            bookingId: { type: 'string' },
            amount: { type: 'number' },
          },
        },
      },
      balance: { type: 'number' },
    },
  },
} as const;
