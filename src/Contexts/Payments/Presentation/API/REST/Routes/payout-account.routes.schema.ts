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
