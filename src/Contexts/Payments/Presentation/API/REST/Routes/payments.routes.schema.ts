const RefusedSchema = {
  description: 'Refused',
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

export const OperationAcceptedSchema = {
  202: {
    description: 'Accepted',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

export const PayoutAccountResSchema = {
  200: {
    description: 'Success',
    type: 'object',
    required: ['id', 'status', 'onboardingUrl'],
    properties: {
      id: { type: 'string' },
      status: { type: 'string' },
      onboardingUrl: { type: 'string' },
    },
  },
  401: RefusedSchema,
  404: RefusedSchema,
} as const;

/** The shape of a provider webhook: which events are acted on, and what their data holds, is the domain's to decide. */
export const WebhookBodySchema = {
  type: 'object',
  required: ['id', 'type', 'created', 'data'],
  properties: {
    id: { type: 'string' },
    type: { type: 'string' },
    created: { type: 'number' },
    data: { type: 'object' },
  },
} as const;
