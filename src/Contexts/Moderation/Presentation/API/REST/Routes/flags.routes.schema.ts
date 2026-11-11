/** Every flag, the newest first: the account flagged, what it did, and the time of the cancellation or the message that raised it. */
export const ListFlagsResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['id', 'accountId', 'kind', 'at'],
      properties: {
        id: { type: 'string' },
        accountId: { type: 'string' },
        kind: { type: 'string', enum: ['many-cancellations', 'same-message'] },
        at: { type: 'string' },
      },
    },
  },
} as const;
