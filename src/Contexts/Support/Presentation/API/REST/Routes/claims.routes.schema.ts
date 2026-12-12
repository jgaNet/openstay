/** A claim's id, in the path. */
export const ClaimParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

/** A claim as the readers of it read it (request 71). */
const ClaimProperties = {
  id: { type: 'string' },
  bookingId: { type: 'string' },
  kind: { type: 'string', enum: ['stay', 'damage'] },
  openedBy: { type: 'string', enum: ['traveller', 'host'] },
  amount: { type: 'number' },
  description: { type: 'string' },
  createdAt: { type: 'string' },
  answer: {
    type: ['object', 'null'],
    required: ['text', 'by', 'at'],
    properties: { text: { type: 'string' }, by: { type: 'string' }, at: { type: 'string' } },
  },
  status: { type: 'string', enum: ['open', 'answered', 'decided'] },
  decision: {
    type: ['object', 'null'],
    required: ['outcome', 'note', 'at'],
    properties: {
      outcome: { type: 'string', enum: ['traveller', 'host', 'rejected'] },
      note: { type: 'string' },
      at: { type: 'string' },
      amount: { type: ['number', 'null'] },
    },
  },
} as const;

/** A claim as one read on its own: with the refund its decision made, or null (request 72). */
const ClaimDetailProperties = {
  ...ClaimProperties,
  refund: {
    type: ['object', 'null'],
    required: ['amount', 'currency', 'status'],
    properties: {
      amount: { type: 'number' },
      currency: { type: 'string' },
      status: { type: 'string', enum: ['owed', 'pending', 'refunded'] },
    },
  },
} as const;

const CLAIM_REQUIRED = [
  'id',
  'bookingId',
  'kind',
  'openedBy',
  'amount',
  'description',
  'createdAt',
  'answer',
  'status',
  'decision',
] as const;

/** A booking's claims, oldest first. */
export const ListClaimsResSchema = {
  200: { type: 'array', items: { type: 'object', required: CLAIM_REQUIRED, properties: ClaimProperties } },
} as const;

/** One claim. */
export const GetClaimResSchema = {
  200: {
    type: 'object',
    required: [...CLAIM_REQUIRED, 'currency', 'refund'],
    properties: { ...ClaimDetailProperties, currency: { type: 'string' } },
  },
} as const;

/** The body that opens a claim: an amount and a description. The domain decides what they may be. */
export const OpenClaimBodySchema = {
  type: 'object',
  required: ['amount', 'description'],
  properties: { amount: { type: 'number' }, description: { type: 'string' } },
} as const;

/** The body of an answer: its text. */
export const AnswerClaimBodySchema = {
  type: 'object',
  required: ['text'],
  properties: { text: { type: 'string' } },
} as const;

/** The body of a decision: its outcome and its note, and an amount for a decision for the traveller (request 72). */
export const DecideClaimBodySchema = {
  type: 'object',
  required: ['outcome', 'note'],
  properties: { outcome: { type: 'string' }, note: { type: 'string' }, amount: { type: ['number', 'null'] } },
} as const;
