/** A payout account as a host reads it: its id, its status and the link to finish the onboarding at. */
const PayoutAccountSchema = {
  type: 'object',
  required: ['id', 'status', 'onboardingUrl'],
  properties: {
    id: { type: 'string' },
    status: { type: 'string' },
    onboardingUrl: { type: 'string' },
  },
} as const;

export const OpenPayoutAccountResSchema = {
  202: {
    description: 'Accepted: the account is the operation result at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

export const GetPayoutAccountResSchema = {
  200: PayoutAccountSchema,
} as const;
