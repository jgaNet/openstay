// By type and required fields only: whether a range makes sense is the domain's to refuse, with its own name.

export const HostRangeQuerySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: {
    from: { type: 'string' },
    to: { type: 'string' },
  },
};

// The listings and the nights a host blocks at once: by type and required fields only, as the calendar's are.
export const BulkNightsBodySchema = {
  type: 'object',
  required: ['listingIds', 'from', 'to'],
  properties: {
    listingIds: { type: 'array', items: { type: 'string' } },
    from: { type: 'string' },
    to: { type: 'string' },
  },
};

export const HostOccupancyResSchema = {
  type: 'array',
  items: {
    type: 'object',
    required: ['listingId', 'availableNights', 'bookedNights', 'occupancy'],
    properties: {
      listingId: { type: 'string' },
      availableNights: { type: 'integer' },
      bookedNights: { type: 'integer' },
      occupancy: { type: 'integer' },
    },
  },
};
