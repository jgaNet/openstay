export const WebhookResSchema = {
  200: {
    type: 'object',
    required: ['received'],
    properties: { received: { type: 'boolean' } },
  },
} as const;
