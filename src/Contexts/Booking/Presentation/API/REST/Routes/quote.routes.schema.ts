// The shapes of the body and the answers, by type and by required fields only: whether a day is real, a stay is as
// long as the listing takes, or a guest count fits, is the domain's to refuse, with its own name, not the schema's.

export const QuoteBodySchema = {
  type: 'object',
  required: ['listingId', 'checkIn', 'checkOut', 'guests'],
  properties: {
    listingId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'number' },
  },
};

export const QuoteIdResSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
};

export const QuoteResSchema = {
  type: 'object',
  required: [
    'id',
    'listingId',
    'checkIn',
    'checkOut',
    'guests',
    'nights',
    'lines',
    'total',
    'cancellationPolicy',
    'validUntil',
  ],
  properties: {
    id: { type: 'string' },
    listingId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'number' },
    nights: { type: 'number' },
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
    validUntil: { type: 'string' },
  },
};
