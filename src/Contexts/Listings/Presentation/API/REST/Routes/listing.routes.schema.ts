// The shapes of the bodies, by type and by required fields only: whether a value is allowed (a title's
// length, a capacity, a policy) is the domain's to refuse, with its own name, not the schema's.

const DescriptionProperties = {
  title: { type: 'string' },
  city: { type: 'string' },
  capacity: { type: 'number' },
  nightlyPrice: { type: 'number' },
  cleaningFee: { type: 'number' },
  cancellationPolicy: { type: 'string' },
};

const DescriptionRequired = ['title', 'city', 'capacity', 'nightlyPrice', 'cleaningFee', 'cancellationPolicy'];

export const DraftBodySchema = {
  type: 'object',
  required: DescriptionRequired,
  properties: DescriptionProperties,
};

export const DescribeBodySchema = {
  type: 'object',
  required: DescriptionRequired,
  properties: DescriptionProperties,
};

export const IdResSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
};

export const ListingResSchema = {
  type: 'object',
  required: ['id', 'hostId', ...DescriptionRequired, 'status'],
  properties: {
    id: { type: 'string' },
    hostId: { type: 'string' },
    ...DescriptionProperties,
    status: { type: 'string' },
  },
};
