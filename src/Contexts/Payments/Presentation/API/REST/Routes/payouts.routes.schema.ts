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

/**
 * A payout as a host lists it: the bookings it pays for, the amount in cents, its status and when the provider accepted it (ADR 37).
 * A payout the provider said failed reads `failed`; the payout that gives way to it is listed beside it (ADR 38).
 */
export const GetMyPayoutsResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['id', 'bookingIds', 'amount', 'status', 'at'],
      properties: {
        id: { type: 'string' },
        bookingIds: { type: 'array', items: { type: 'string' } },
        amount: { type: 'number' },
        status: { type: 'string', enum: ['pending', 'paid', 'failed'] },
        at: { type: 'string' },
      },
    },
  },
} as const;
