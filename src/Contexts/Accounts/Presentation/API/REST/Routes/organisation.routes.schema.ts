export const CreateOrganisationBodySchema = {
  type: 'object',
  required: ['name'],
  properties: { name: { type: 'string' } },
};

export const OrganisationResSchema = {
  type: 'object',
  required: ['id', 'name', 'ownerId', 'listingIds', 'members'],
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    ownerId: { type: 'string' },
    listingIds: { type: 'array', items: { type: 'string' } },
    members: {
      type: 'array',
      items: {
        type: 'object',
        required: ['accountId', 'email', 'role'],
        properties: {
          accountId: { type: 'string' },
          email: { type: 'string' },
          role: { type: 'string', enum: ['manager', 'viewer'] },
        },
      },
    },
  },
};

export const OrganisationIdResSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
};
