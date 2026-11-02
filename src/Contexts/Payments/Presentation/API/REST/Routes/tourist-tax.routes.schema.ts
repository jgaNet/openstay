// By type and required fields only: whether the month is one is the domain's to refuse, with its own name.

export const TouristTaxQuerySchema = {
  type: 'object',
  required: ['month'],
  properties: {
    month: { type: 'string' },
  },
};

// The tourist tax collected: one entry per city, in alphabetical order, only those with something collected.
export const TouristTaxResSchema = {
  type: 'array',
  items: {
    type: 'object',
    required: ['city', 'collected'],
    properties: {
      city: { type: 'string' },
      collected: { type: 'number' },
    },
  },
};
