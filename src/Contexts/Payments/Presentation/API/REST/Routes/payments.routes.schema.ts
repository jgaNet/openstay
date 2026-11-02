/** Accepted at once: the provider's payment id and the page to pay on are the operation's result. */
export const PayBookingResSchema = {
  202: {
    description: 'Accepted: the payment is the operation result at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
  401: {
    type: 'object',
    required: ['message'],
    properties: { message: { type: 'string' } },
  },
} as const;
