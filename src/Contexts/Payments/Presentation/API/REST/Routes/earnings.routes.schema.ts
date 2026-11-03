// By type and required fields only: whether the year is one is the domain's to refuse, with its own name.

export const EarningsQuerySchema = {
  type: 'object',
  required: ['year'],
  properties: {
    year: { type: 'string' },
  },
};

// The earnings: one entry per month in which something happened, oldest first.
export const EarningsResSchema = {
  type: 'array',
  items: {
    type: 'object',
    required: ['month', 'charged', 'fees', 'refunded', 'paidOut'],
    properties: {
      month: { type: 'string' },
      charged: { type: 'number' },
      fees: { type: 'number' },
      refunded: { type: 'number' },
      paidOut: { type: 'number' },
    },
  },
};
