// The house rules as a quote and a booking show them: the shape only, the times are the listing's to have stated.

export const HouseRulesSchema = {
  type: 'object',
  required: ['pets', 'smoking', 'events', 'checkInFrom', 'checkOutBefore'],
  properties: {
    pets: { type: 'boolean' },
    smoking: { type: 'boolean' },
    events: { type: 'boolean' },
    checkInFrom: { type: 'string' },
    checkOutBefore: { type: 'string' },
  },
};
