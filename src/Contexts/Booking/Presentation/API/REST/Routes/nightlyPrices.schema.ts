/** The price of each night of a stay, in date order: its date and its price in cents, before any discount. */
export const NightlyPricesSchema = {
  type: 'array',
  items: {
    type: 'object',
    required: ['date', 'price'],
    properties: {
      date: { type: 'string' },
      price: { type: 'number' },
    },
  },
};
