/** A month to read, as an administrator asks for it: `month`, written YYYY-MM. Shape only; the domain refuses a month that is not one. */
export const PaymentCostsQuerySchema = {
  type: 'object',
  required: ['month'],
  properties: { month: { type: 'string' }, currency: { type: 'string' } },
} as const;

const integer = { type: 'integer' } as const;

/** The month's payment costs: what the provider took and who bore its fees, and the bookings declared paid directly (feature 83). */
export const PaymentCostsResSchema = {
  200: {
    type: 'object',
    required: ['month', 'currency', 'provider', 'direct'],
    properties: {
      month: { type: 'string' },
      currency: { type: 'string' },
      provider: {
        type: 'object',
        required: ['payments', 'amount', 'fees', 'boreByHost', 'boreByOpenStay', 'boreByTraveller'],
        properties: {
          payments: integer,
          amount: integer,
          fees: integer,
          boreByHost: integer,
          boreByOpenStay: integer,
          boreByTraveller: integer,
        },
      },
      direct: {
        type: 'object',
        required: ['payments', 'amount', 'fees'],
        properties: { payments: integer, amount: integer, fees: integer },
      },
    },
  },
} as const;
