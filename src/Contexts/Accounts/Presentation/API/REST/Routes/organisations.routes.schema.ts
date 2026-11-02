/**
 * The bodies are checked for their shape only: a name that is not a string is a 400. Its length and its spaces are
 * the domain's to refuse, as the name is an organisation's rule. The same holds for a member's email and role: a role
 * that is not `manager` or `viewer` is refused by the operation, not by the transport.
 */
export const CreateOrganisationBodySchema = {
  type: 'object',
  required: ['name'],
  properties: { name: { type: 'string' } },
} as const;

export const AddMemberBodySchema = {
  type: 'object',
  required: ['email', 'role'],
  properties: { email: { type: 'string' }, role: { type: 'string' } },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

const AcceptedSchema = {
  202: {
    description: 'Accepted: the operation is followed at its operation id',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
  401: RefusedSchema,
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

export const AddMemberResSchema = AcceptedSchema;
export const RemoveMemberResSchema = AcceptedSchema;

const MemberProperties = {
  accountId: { type: 'string' },
  email: { type: 'string' },
  role: { type: 'string' },
} as const;

const OrganisationProperties = {
  id: { type: 'string' },
  name: { type: 'string' },
  ownerId: { type: 'string' },
  listingIds: { type: 'array', items: { type: 'string' } },
  members: {
    type: 'array',
    items: { type: 'object', required: Object.keys(MemberProperties), properties: MemberProperties },
  },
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
