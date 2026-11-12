/** A month as a host asks for it: `month` written YYYY-MM. Shape only; the domain refuses a month that is not one. */
export const GetTouristTaxQuerySchema = {
  type: 'object',
  required: ['month'],
  properties: { month: { type: 'string' } },
} as const;

/** The tourist tax a host collected per city in the month, the cities in alphabetical order (ADR 42). */
export const GetTouristTaxResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['city', 'currency', 'collected'],
      properties: {
        city: { type: 'string' },
        currency: { type: 'string' },
        collected: { type: 'number' },
      },
    },
  },
} as const;
