/**
 * A client that acts for the signed-in account (ADR 104), as the transport notes it on every call and as the person may
 * register it by hand, or consent to it again (ADR 138): its shape only; which scopes count is the domain's.
 */
export const UseAgentAccessBodySchema = {
  type: 'object',
  required: ['clientId', 'scopes'],
  properties: {
    clientId: { type: 'string' },
    clientName: { type: 'string' },
    scopes: { type: 'array', items: { type: 'string' } },
  },
  additionalProperties: false,
} as const;

export const AgentAccessParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

export const AcceptedResSchema = {
  202: {
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

export const GetMyAgentsResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['id', 'clientId', 'clientName', 'scopes', 'grantedAt', 'lastUsedAt', 'status'],
      properties: {
        id: { type: 'string' },
        clientId: { type: 'string' },
        clientName: { type: ['string', 'null'] },
        scopes: { type: 'array', items: { type: 'string' } },
        grantedAt: { type: 'string' },
        lastUsedAt: { type: 'string' },
        status: { type: 'string' },
      },
    },
  },
} as const;
