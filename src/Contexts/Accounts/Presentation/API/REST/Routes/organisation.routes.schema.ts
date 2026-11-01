export const CreateOrganisationBodySchema = {
  type: 'object',
  required: ['name'],
  properties: { name: { type: 'string' } },
};

export const OrganisationResSchema = {
  type: 'object',
  required: ['id', 'name', 'ownerId', 'listingIds'],
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    ownerId: { type: 'string' },
    listingIds: { type: 'array', items: { type: 'string' } },
  },
};

export const OrganisationIdResSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
};
