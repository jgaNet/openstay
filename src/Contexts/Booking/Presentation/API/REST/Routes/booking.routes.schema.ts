// The shapes of the body and the answers, by type and by required fields only: whether a quote may be booked, or a key
// is usable, is the domain's to refuse, with its own name, not the schema's.

export const BookBodySchema = {
  type: 'object',
  required: ['quoteId'],
  properties: { quoteId: { type: 'string' } },
};

export const BookingIdResSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
};

export const BookingResSchema = {
  type: 'object',
  required: [
    'id',
    'listingId',
    'travellerId',
    'hostId',
    'checkIn',
    'checkOut',
    'guests',
    'lines',
    'total',
    'cancellationPolicy',
    'status',
  ],
  properties: {
    id: { type: 'string' },
    listingId: { type: 'string' },
    travellerId: { type: 'string' },
    hostId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'number' },
    lines: {
      type: 'array',
      items: {
        type: 'object',
        required: ['label', 'for', 'amount'],
        properties: {
          label: { type: 'string' },
          for: { type: 'string', enum: ['host', 'external', 'platform'] },
          amount: { type: 'number' },
        },
      },
    },
    total: { type: 'number' },
    cancellationPolicy: { type: 'string' },
    status: { type: 'string', enum: ['requested', 'confirmed', 'declined', 'expired'] },
    expiresAt: { type: 'string' },
  },
};

export const BookingListResSchema = {
  type: 'array',
  items: BookingResSchema,
};
