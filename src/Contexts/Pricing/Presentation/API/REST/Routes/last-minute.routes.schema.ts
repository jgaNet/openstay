// The discount: each a whole number. Which days it reaches (1 to 30) and what it takes (0 to 50) is the domain's to say.
export const LastMinuteBodySchema = {
  type: 'object',
  required: ['withinDays', 'percent'],
  properties: { withinDays: { type: 'number' }, percent: { type: 'number' } },
};
