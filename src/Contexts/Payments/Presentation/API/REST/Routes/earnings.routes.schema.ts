/** A year as a host asks for it, written YYYY. Shape only; the domain refuses a year that is not four digits (ADR 50). */
export const GetMyEarningsQuerySchema = {
  type: 'object',
  required: ['year'],
  properties: { year: { type: 'string' } },
} as const;

/** A month of a host's earnings: `month` as YYYY-MM, and four amounts in cents, each a magnitude (ADR 50). */
export const GetMyEarningsResSchema = {
  200: {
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
  },
} as const;
