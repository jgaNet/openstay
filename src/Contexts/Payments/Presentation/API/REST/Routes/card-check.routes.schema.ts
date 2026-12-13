/** A traveller's card check (the free-hosting storm): its status, the page the card is verified on, and when it was verified. */
const CardCheckSchema = {
  type: 'object',
  required: ['status', 'checkUrl', 'verifiedAt'],
  properties: {
    status: { type: 'string', enum: ['started', 'verified', 'ended'] },
    checkUrl: { type: ['string', 'null'] },
    verifiedAt: { type: ['string', 'null'] },
  },
} as const;

/** The path on Port Ouvert's site the provider's page sends the traveller back to; the home page when it is left out or is not one. */
export const VerifyCardBodySchema = {
  type: ['object', 'null'],
  properties: { returnTo: { type: 'string' }, another: { type: 'boolean' } },
} as const;

export const VerifyCardResSchema = {
  202: {
    description: 'Accepted: the card check is the operation result at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

export const GetCardCheckResSchema = {
  200: CardCheckSchema,
} as const;
