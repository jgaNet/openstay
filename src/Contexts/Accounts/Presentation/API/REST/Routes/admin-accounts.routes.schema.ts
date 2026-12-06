/** An administrator's account routes (request 66): the shapes only, the values are the domain's to refuse. */
export const AdminAccountParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

export const SuspendAccountBodySchema = {
  type: 'object',
  required: ['reason'],
  properties: { reason: { type: 'string' } },
} as const;

export const ReinstateAccountBodySchema = {
  type: 'object',
  required: ['note'],
  properties: { note: { type: 'string' } },
} as const;

const AdminRefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

/** Accepted at once: the outcome is followed at the operation, and a refusal of the domain is its ERROR (request 66). A non-administrator is 403 at once. */
export const AdminCommandResSchema = {
  202: {
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
  401: AdminRefusedSchema,
  403: AdminRefusedSchema,
} as const;

export const GetAccountResSchema = {
  200: {
    type: 'object',
    required: ['id', 'email', 'roles', 'status', 'demo'],
    properties: {
      id: { type: 'string' },
      email: { type: ['string', 'null'] },
      roles: { type: 'array', items: { type: 'string', enum: ['traveller', 'host'] } },
      status: { type: 'string', enum: ['active', 'suspended', 'closed'] },
      demo: {
        type: 'boolean',
        description: 'Whether an administrator marked it as a demo account: every listing of the host is an example',
      },
    },
  },
  401: AdminRefusedSchema,
  403: AdminRefusedSchema,
  404: AdminRefusedSchema,
} as const;
