// By type and required fields only: whether a range makes sense is the domain's to refuse, with its own name.

export const StatementQuerySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: {
    from: { type: 'string' },
    to: { type: 'string' },
  },
};

// The statement's answer: its lines oldest first, and the balance at the end of the range.
export const StatementResSchema = {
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
          type: { type: 'string' },
          bookingId: { type: 'string' },
          amount: { type: 'number' },
        },
      },
    },
    balance: { type: 'number' },
  },
};
