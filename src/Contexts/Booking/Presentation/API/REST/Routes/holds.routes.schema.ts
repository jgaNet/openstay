// The shapes of the body and the answers, by type and by required fields only: whether a stay may be held, or a guest count
// is allowed, is the domain's to refuse, with its own name, not the schema's.

export const HoldBodySchema = {
  type: 'object',
  required: ['listingId', 'checkIn', 'checkOut', 'guests'],
  properties: {
    listingId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'number' },
  },
};

export const HoldIdResSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
};

export const HoldListResSchema = {
  type: 'array',
  items: {
    type: 'object',
    required: ['id', 'listingId', 'checkIn', 'checkOut', 'guests', 'expiresAt'],
    properties: {
      id: { type: 'string' },
      listingId: { type: 'string' },
      checkIn: { type: 'string' },
      checkOut: { type: 'string' },
      guests: { type: 'number' },
      expiresAt: { type: 'string' },
    },
  },
};
