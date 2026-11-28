/**
 * A receipt as a traveller lists it: its number, its kind (`payment` or `refund`), the booking, the amount in cents (positive for a
 * refund too) and when the provider made the movement. The list is the most recent first (feature 46).
 */
export const GetMyReceiptsResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['number', 'kind', 'bookingId', 'amount', 'currency', 'cardFee', 'at'],
      properties: {
        number: { type: 'number' },
        kind: { type: 'string', enum: ['payment', 'refund'] },
        bookingId: { type: 'string' },
        amount: { type: 'number' },
        currency: { type: 'string' },
        cardFee: { type: 'number' },
        at: { type: 'string' },
      },
    },
  },
} as const;
