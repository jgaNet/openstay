/**
 * The bodies are checked for their shape only: a name that is not a string is a 400. Its length and its spaces are
 * the domain's to refuse, as the name is an organisation's rule.
 */
export const CreateOrganisationBodySchema = {
  type: 'object',
  required: ['name'],
  properties: { name: { type: 'string' } },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

export const CreateOrganisationResSchema = {
  202: {
    description: 'Accepted: the new organisation id is the operation result',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
  401: RefusedSchema,
} as const;

const OrganisationProperties = {
  id: { type: 'string' },
  name: { type: 'string' },
  ownerId: { type: 'string' },
  listingIds: { type: 'array', items: { type: 'string' } },
} as const;

const OrganisationSchema = {
  type: 'object',
  required: Object.keys(OrganisationProperties),
  properties: OrganisationProperties,
} as const;

export const GetOrganisationResSchema = {
  200: OrganisationSchema,
  401: RefusedSchema,
  403: RefusedSchema,
  404: RefusedSchema,
} as const;

export const GetMyOrganisationsResSchema = {
  200: { type: 'array', items: OrganisationSchema },
  401: RefusedSchema,
  403: RefusedSchema,
} as const;
