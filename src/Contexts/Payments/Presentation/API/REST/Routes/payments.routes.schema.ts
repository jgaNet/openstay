/** Accepted at once: the provider's payment id and the page to pay on are the operation's result. */
export const PayBookingResSchema = {
  202: {
    description: 'Accepted: the payment is the operation result at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
  401: {
    type: 'object',
    required: ['message'],
    properties: { message: { type: 'string' } },
  },
} as const;

/** Accepted at once: the declaration has no result of its own; a refusal is the operation's error (ADR 40). */
export const DeclarePaidResSchema = {
  202: {
    description: 'Accepted: a refusal is the operation error at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
  401: {
    type: 'object',
    required: ['message'],
    properties: { message: { type: 'string' } },
  },
} as const;

/** The body of a host's refund: an amount in cents and a reason. What they may be is the domain's to refuse (ADR 36). */
export const RefundBookingBodySchema = {
  type: 'object',
  required: ['amount', 'reason'],
  properties: {
    amount: { type: 'number' },
    reason: { type: 'string' },
  },
} as const;

/** Accepted at once: the refund's id is the operation's result, at GET /v1/operations/{operationId} (ADR 36). */
export const RefundBookingResSchema = {
  202: {
    description: 'Accepted: the refund id is the operation result at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
  401: {
    type: 'object',
    required: ['message'],
    properties: { message: { type: 'string' } },
  },
} as const;

/** The refunds of a booking, oldest first; `by` is null for the one a cancellation or a lapse owes (ADR 36). */
export const BookingRefundsResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['id', 'amount', 'currency', 'reason', 'by', 'status', 'at'],
      properties: {
        id: { type: 'string' },
        amount: { type: 'number' },
        currency: { type: 'string' },
        reason: { type: ['string', 'null'] },
        by: { type: ['string', 'null'] },
        status: { type: 'string', enum: ['owed', 'pending', 'refunded'] },
        at: { type: 'string' },
      },
    },
  },
  401: {
    type: 'object',
    required: ['message'],
    properties: { message: { type: 'string' } },
  },
} as const;

/** The proof's name, in the query; its length is the domain's to refuse (feature 73). */
export const SendTransferProofQuerySchema = {
  type: 'object',
  required: ['name'],
  properties: { name: { type: 'string' } },
} as const;

/** The proof as it is kept: its id, its type read from its bytes, and its size in bytes (feature 73). */
export const SendTransferProofResSchema = {
  201: {
    type: 'object',
    required: ['id', 'type', 'size'],
    properties: {
      id: { type: 'string' },
      type: { type: 'string', description: 'application/pdf, image/jpeg or image/png, read from the bytes' },
      size: { type: 'integer', description: 'In bytes' },
    },
  },
} as const;

/** Accepted at once: whether the caller may confirm the transfer, and whether one waits, are decided when it runs (feature 73). */
export const ConfirmTransferResSchema = DeclarePaidResSchema;

/** The host side's reason for contesting a transfer; its length is the domain's to refuse (feature 73). */
export const ContestTransferBodySchema = {
  type: 'object',
  required: ['reason'],
  properties: { reason: { type: 'string' } },
} as const;

/** Accepted at once: whether the caller may contest the transfer, the reason, and whether one waits are decided when it runs. */
export const ContestTransferResSchema = DeclarePaidResSchema;
