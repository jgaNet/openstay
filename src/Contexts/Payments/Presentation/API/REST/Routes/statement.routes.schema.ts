/**
 * A range of days as a host asks for it: `from` the first day, `to` the day after the last (not included), and the `currency` of the
 * statement, `EUR` when none is given. Shape only; the domain refuses a range that makes no sense or a currency that is not one of the four.
 */
export const GetMyStatementQuerySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: { from: { type: 'string' }, to: { type: 'string' }, currency: { type: 'string' } },
} as const;

/** A statement in one currency: its lines, each when the provider said it happened, what it was, of which booking, and the money in minor units (ADR 39, ADR 88). */
export const GetMyStatementResSchema = {
  200: {
    type: 'object',
    required: ['currency', 'lines', 'balance'],
    properties: {
      currency: { type: 'string' },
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
