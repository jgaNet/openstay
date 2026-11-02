// By type and required fields only: whether the day is one is the domain's to refuse, with its own name.

export const ReconciliationQuerySchema = {
  type: 'object',
  required: ['date'],
  properties: {
    date: { type: 'string' },
  },
};

// The reconciliation's answer: how many pairs agree, and every pair that does not, with the amount each side has.
export const ReconciliationResSchema = {
  type: 'object',
  required: ['date', 'matched', 'mismatches'],
  properties: {
    date: { type: 'string' },
    matched: { type: 'number' },
    mismatches: {
      type: 'array',
      items: {
        type: 'object',
        required: ['type', 'reference', 'provider', 'openstay'],
        properties: {
          type: { type: 'string' },
          reference: { type: 'string' },
          provider: { type: ['number', 'null'] },
          openstay: { type: ['number', 'null'] },
        },
      },
    },
  },
};
