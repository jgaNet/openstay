// The shape of the answer, by type and by required fields only.

export const ReceiptsResSchema = {
  type: 'array',
  items: {
    type: 'object',
    required: ['number', 'kind', 'bookingId', 'amount', 'at'],
    properties: {
      number: { type: 'number' },
      kind: { type: 'string' },
      bookingId: { type: 'string' },
      amount: { type: 'number' },
      at: { type: 'string' },
    },
  },
};
