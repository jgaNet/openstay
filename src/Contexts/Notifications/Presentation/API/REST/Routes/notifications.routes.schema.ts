/** The body of a mark: the newest notification the account has seen. Whether it is one of its own is the domain's to decide. */
export const MarkNotificationsReadBodySchema = {
  type: 'object',
  required: ['upTo'],
  properties: { upTo: { type: 'string' } },
} as const;

/** The account's latest notifications, newest first, and how many are new; each with the listing and the person it is about (ADR 168). */
export const GetMyNotificationsResSchema = {
  200: {
    type: 'object',
    required: ['unread', 'notifications'],
    properties: {
      unread: { type: 'integer' },
      notifications: {
        type: 'array',
        items: {
          type: 'object',
          required: [
            'id',
            'kind',
            'title',
            'body',
            'url',
            'at',
            'unread',
            'bookingId',
            'listingId',
            'listing',
            'person',
          ],
          properties: {
            id: { type: 'string' },
            kind: { type: 'string' },
            title: { type: 'string' },
            body: { type: 'string' },
            url: { type: 'string' },
            at: { type: ['string', 'null'] },
            unread: { type: 'boolean' },
            bookingId: { type: ['string', 'null'] },
            listingId: { type: ['string', 'null'] },
            listing: {
              type: ['object', 'null'],
              required: ['id', 'title', 'photo'],
              properties: { id: { type: 'string' }, title: { type: 'string' }, photo: { type: ['string', 'null'] } },
            },
            person: {
              type: ['object', 'null'],
              required: ['name', 'role'],
              properties: { name: { type: 'string' }, role: { type: 'string', enum: ['traveller', 'host'] } },
            },
          },
        },
      },
    },
  },
} as const;
