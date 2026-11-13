/** A year as a host asks for it, written YYYY, and the `currency` of the earnings, `EUR` when none is given. Shape only; the domain refuses the rest (ADR 50, ADR 88). */
export const GetMyEarningsQuerySchema = {
  type: 'object',
  required: ['year'],
  properties: { year: { type: 'string' }, currency: { type: 'string' } },
} as const;

/** A month of a host's earnings in one currency: `month` as YYYY-MM, and four amounts in its minor unit, each a magnitude (ADR 50, ADR 88). */
export const GetMyEarningsResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['month', 'currency', 'charged', 'fees', 'refunded', 'paidOut'],
      properties: {
        month: { type: 'string' },
        currency: { type: 'string' },
        charged: { type: 'number' },
        fees: { type: 'number' },
        refunded: { type: 'number' },
        paidOut: { type: 'number' },
      },
    },
  },
} as const;
