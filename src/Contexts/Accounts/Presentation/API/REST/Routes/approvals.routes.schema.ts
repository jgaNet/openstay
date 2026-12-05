/**
 * An approval asked of the signed-in account (ADR 100): the operation's name, the intention's id, its digest and its expiry, as
 * the intention's context answered them. Its shape only: whether the intention still stands is the domain's.
 */
export const RequestApprovalBodySchema = {
  type: 'object',
  required: ['operation', 'intentionId', 'digest', 'expiresAt'],
  properties: {
    operation: { type: 'string' },
    intentionId: { type: 'string' },
    digest: { type: 'string' },
    expiresAt: { type: 'string' },
  },
  additionalProperties: false,
} as const;

const RefusedSchema = {
  type: 'object',
  required: ['error', 'message'],
  properties: { error: { type: 'string' }, message: { type: 'string' } },
} as const;

/** Requested at once: the approval's id, the page of OpenStay's where the person grants it, and when it expires. */
export const RequestApprovalResSchema = {
  201: {
    type: 'object',
    required: ['id', 'approveUrl', 'expiresAt'],
    properties: { id: { type: 'string' }, approveUrl: { type: 'string' }, expiresAt: { type: 'string' } },
  },
  401: RefusedSchema,
  422: RefusedSchema,
} as const;

export const ApprovalParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

export const GrantApprovalResSchema = {
  202: {
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

export const GetMyApprovalsResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: [
        'id',
        'operation',
        'intentionId',
        'digest',
        'client',
        'requestedAt',
        'expiresAt',
        'grantedAt',
        'usedAt',
        'status',
      ],
      properties: {
        id: { type: 'string' },
        operation: { type: 'string' },
        intentionId: { type: 'string' },
        digest: { type: 'string' },
        client: {
          type: ['object', 'null'],
          required: ['id', 'name'],
          properties: { id: { type: 'string' }, name: { type: ['string', 'null'] } },
          description: 'The client that asked, acting for the account (ADR 104); null when the person asked themselves',
        },
        requestedAt: { type: 'string' },
        expiresAt: { type: 'string' },
        grantedAt: { type: ['string', 'null'] },
        usedAt: { type: ['string', 'null'] },
        status: { type: 'string' },
      },
    },
  },
} as const;
