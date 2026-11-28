/** A day to reconcile, as an administrator asks for it: `date`, written YYYY-MM-DD. Shape only; the domain refuses a day that is not one. */
export const ReconcileQuerySchema = {
  type: 'object',
  required: ['date'],
  properties: { date: { type: 'string' } },
} as const;

/** The day compared: how many pairs agree, and each pair that does not, with the amount each side has (null where it has none). */
export const ReconcileResSchema = {
  200: {
    type: 'object',
    required: ['date', 'matched', 'mismatches'],
    properties: {
      date: { type: 'string' },
      matched: { type: 'integer' },
      mismatches: {
        type: 'array',
        items: {
          type: 'object',
          required: ['type', 'reference', 'currency', 'provider', 'openstay'],
          properties: {
            type: { type: 'string' },
            reference: { type: 'string' },
            currency: { type: 'string' },
            provider: { type: ['number', 'null'] },
            openstay: { type: ['number', 'null'] },
          },
        },
      },
    },
  },
} as const;
