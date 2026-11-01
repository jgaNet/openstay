// The shapes of the query and the answer, by type and by the fields a search may name. Every query value is
// text on the wire; whether a value is allowed (a city, a real day, a stay of at least one night, a number of
// guests of 1 or more, a highest price in cents, amenities of the list, pets true or false) is the domain's to
// refuse, with its own name, not the schema's.

export const SearchQuerySchema = {
  type: 'object',
  properties: {
    city: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'string' },
    maxPrice: { type: 'string' },
    amenities: { type: 'string' },
    pets: { type: 'string' },
    south: { type: 'string' },
    west: { type: 'string' },
    north: { type: 'string' },
    east: { type: 'string' },
  },
};

export const FoundListingsResSchema = {
  type: 'array',
  items: {
    type: 'object',
    required: [
      'id',
      'hostId',
      'title',
      'city',
      'capacity',
      'nightlyPrice',
      'cleaningFee',
      'cancellationPolicy',
      'status',
    ],
    properties: {
      id: { type: 'string' },
      hostId: { type: 'string' },
      title: { type: 'string' },
      city: { type: 'string' },
      capacity: { type: 'number' },
      nightlyPrice: { type: 'number' },
      cleaningFee: { type: 'number' },
      cancellationPolicy: { type: 'string' },
      status: { type: 'string' },
    },
  },
};
