// The shape of the answer, by type and by required fields only.

export const PayoutAccountResSchema = {
  type: 'object',
  required: ['id', 'status', 'onboardingUrl'],
  properties: {
    id: { type: 'string' },
    status: { type: 'string' },
    onboardingUrl: { type: 'string' },
  },
};

// The schedule and the weekday are strings (the weekday may be null); which are allowed is the domain's to say.
export const PayoutScheduleBodySchema = {
  type: 'object',
  required: ['schedule'],
  properties: { schedule: { type: 'string' }, weekday: { type: ['string', 'null'] } },
};

export const PayoutScheduleResSchema = {
  type: 'object',
  required: ['schedule', 'weekday'],
  properties: { schedule: { type: 'string' }, weekday: { type: ['string', 'null'] } },
};
