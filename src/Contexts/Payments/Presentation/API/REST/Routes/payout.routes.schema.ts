// The shape of the answer, by type and by required fields only.

export const PayoutsResSchema = {
  type: 'array',
  items: {
    type: 'object',
    required: ['id', 'bookingIds', 'amount', 'status', 'at'],
    properties: {
      id: { type: 'string' },
      bookingIds: { type: 'array', items: { type: 'string' } },
      amount: { type: 'number' },
      status: { type: 'string' },
      at: { type: 'string' },
    },
  },
};
