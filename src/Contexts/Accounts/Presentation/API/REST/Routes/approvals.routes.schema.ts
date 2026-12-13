/**
 * An approval asked of the signed-in account (ADR 100): the operation's name, the intention's id, its digest and its expiry, as
 * the intention's context answered them; and the operation's arguments beside the intention, by name, which it runs with once
 * granted (ADR 119). Its shape only: whether the intention still stands, and whether the arguments are what the operation needs,
 * is the domain's.
 */
export const RequestApprovalBodySchema = {
  type: 'object',
  required: ['operation', 'intentionId', 'digest', 'expiresAt'],
  properties: {
    operation: { type: 'string' },
    intentionId: { type: 'string' },
    digest: { type: 'string' },
    expiresAt: { type: 'string' },
    arguments: {
      type: 'object',
      description:
        'The operation’s arguments other than the intention and the approval, by name (an amount and a reason, new dates, a note)',
    },
  },
  additionalProperties: false,
} as const;

const RefusedSchema = {
  type: 'object',
  required: ['error', 'message'],
  properties: { error: { type: 'string' }, message: { type: 'string' } },
} as const;

/** Requested at once: the approval's id, the page of Port Ouvert's where the person grants it, when it expires, and where it stands. */
export const RequestApprovalResSchema = {
  201: {
    type: 'object',
    required: ['id', 'approveUrl', 'expiresAt', 'status'],
    properties: {
      id: { type: 'string' },
      approveUrl: { type: 'string' },
      expiresAt: { type: 'string' },
      status: { type: 'string' },
    },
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

/**
 * An approval as its account reads it (ADR 119): where it stands (`pending`, `granted`, `executed`, `failed`, `refused`,
 * `expired`), the time of each step, the operation's arguments, its result once executed and the rule that refused it once failed.
 */
export const ApprovalSchema = {
  type: 'object',
  required: [
    'id',
    'operation',
    'intentionId',
    'digest',
    'arguments',
    'client',
    'status',
    'requestedAt',
    'grantedAt',
    'executedAt',
    'failedAt',
    'refusedAt',
    'expiresAt',
    'result',
    'error',
  ],
  properties: {
    id: { type: 'string' },
    operation: { type: 'string' },
    intentionId: { type: 'string' },
    digest: { type: 'string' },
    // Untyped, as `result` is, so that every name the asker gave is answered: an object of the operation's arguments, `{}` when none.
    arguments: { description: 'The operation’s arguments beside the intention, by name, as the asker gave them' },
    client: {
      type: ['object', 'null'],
      required: ['id', 'name'],
      properties: { id: { type: 'string' }, name: { type: ['string', 'null'] } },
      description: 'The client that asked, acting for the account (ADR 104); null when the person asked themselves',
    },
    status: { type: 'string' },
    requestedAt: { type: 'string' },
    grantedAt: { type: ['string', 'null'] },
    executedAt: { type: ['string', 'null'] },
    failedAt: { type: ['string', 'null'] },
    refusedAt: { type: ['string', 'null'] },
    expiresAt: { type: 'string' },
    result: {
      description: 'What the operation answered when it ran, as its route answers it; null until then',
    },
    error: {
      type: ['object', 'null'],
      required: ['name', 'status'],
      properties: { name: { type: 'string' }, status: { type: 'integer' } },
      description:
        'The rule that refused the operation and the HTTP status of that refusal, while the approval stands failed',
    },
  },
} as const;

export const GetApprovalResSchema = {
  200: ApprovalSchema,
  401: RefusedSchema,
  403: RefusedSchema,
  404: RefusedSchema,
} as const;

export const GetMyApprovalsResSchema = {
  200: { type: 'array', items: ApprovalSchema },
} as const;
