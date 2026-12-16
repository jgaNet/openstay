/** An event venue's deposit (the event-venues storm); every amount in the minor unit of `currency`. */
const DepositSchema = {
  type: 'object',
  required: [
    'bookingId',
    'amount',
    'currency',
    'status',
    'holdOn',
    'releaseOn',
    'failure',
    'claimed',
    'claimId',
    'captured',
    'digest',
  ],
  properties: {
    bookingId: { type: 'string' },
    amount: { type: 'integer' },
    currency: { type: 'string' },
    status: { type: 'string', enum: ['requested', 'held', 'hold-failed', 'released', 'waived', 'captured'] },
    holdOn: { type: 'string' },
    releaseOn: { type: 'string' },
    failure: { type: ['string', 'null'] },
    claimed: { type: 'boolean' },
    claimId: { type: ['string', 'null'] },
    captured: { type: ['integer', 'null'] },
    digest: {
      type: 'string',
      description:
        'What binds an approval to waiving this deposit as it stands (ADR 100): request_approval is asked with it',
    },
  },
} as const;

export const GetDepositResSchema = {
  200: DepositSchema,
} as const;

export const DepositCommandResSchema = {
  202: {
    description: 'Accepted: the deposit is the operation result at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;
