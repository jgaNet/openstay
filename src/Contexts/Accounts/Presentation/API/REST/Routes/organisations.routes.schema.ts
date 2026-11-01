// The shapes only: which values are allowed is the domain's to refuse, behind the 202 (API-BODY-SHAPE).

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

export const CreateOrganisationBodySchema = {
  type: 'object',
  required: ['name'],
  properties: { name: { type: 'string' } },
} as const;

export const CreateOrganisationResSchema = {
  202: {
    description: 'Accepted: the outcome is read at GET /v1/operations/:operationId, and is the new organisation',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string', format: 'uuid' } },
  },
  400: RefusedSchema,
} as const;

export const OrganisationParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

const OrganisationItemSchema = {
  type: 'object',
  required: ['id', 'name', 'ownerId', 'listingIds'],
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    ownerId: { type: 'string' },
    listingIds: { type: 'array', items: { type: 'string' } },
  },
} as const;

export const GetOrganisationResSchema = {
  200: { description: 'Success', ...OrganisationItemSchema },
  404: RefusedSchema,
} as const;

export const GetMyOrganisationsResSchema = {
  200: { description: 'Success', type: 'array', items: OrganisationItemSchema },
  401: RefusedSchema,
} as const;
