/** A refusal, named by the rule that refused it (request 1): `error` is the rule's name, `message` says why in words. */
const RefusedSchema = {
  type: 'object',
  required: ['error', 'message'],
  properties: { error: { type: 'string' }, message: { type: 'string' } },
} as const;

/** Whether payouts are paused, since when (ISO 8601) and why; `since` and `reason` are `null` when they are not. */
export const PayoutStatusSchema = {
  type: 'object',
  required: ['paused', 'since', 'reason'],
  properties: {
    paused: { type: 'boolean' },
    since: { type: ['string', 'null'] },
    reason: { type: ['string', 'null'] },
  },
} as const;

/** The body of a pause: its shape only is checked here. The reason's length is the domain's to refuse (API-BODY-SHAPE). */
export const PausePayoutsBodySchema = {
  type: 'object',
  required: ['reason'],
  properties: { reason: { type: 'string' } },
} as const;

const Unauthenticated = { type: 'object', required: ['message'], properties: { message: { type: 'string' } } } as const;

export const PayoutPauseResSchema = {
  200: PayoutStatusSchema,
  401: Unauthenticated,
  403: RefusedSchema,
  422: RefusedSchema,
} as const;
