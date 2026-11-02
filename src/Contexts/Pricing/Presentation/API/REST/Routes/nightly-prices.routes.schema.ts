// The nights: a list of { date, nightlyPrice }, each a string and a number. How many nights, which are real days and which
// prices are allowed is the domain's to say (its refusal is the operation's answer), so no keyword here rules on a value.
export const NightlyPricesBodySchema = {
  type: 'object',
  required: ['prices'],
  properties: {
    prices: {
      type: 'array',
      items: {
        type: 'object',
        required: ['date', 'nightlyPrice'],
        properties: { date: { type: 'string' }, nightlyPrice: { type: 'number' } },
      },
    },
  },
};
