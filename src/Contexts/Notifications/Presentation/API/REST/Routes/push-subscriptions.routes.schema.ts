/**
 * What the browser's Push API hands over (`PushSubscription.toJSON()`): the endpoint and its two keys. Its shape only: whether the
 * endpoint is an https address and the keys base64url is the domain's to decide (InvalidPushSubscription).
 */
export const SubscribeToPushBodySchema = {
  type: 'object',
  required: ['endpoint', 'keys'],
  properties: {
    endpoint: { type: 'string' },
    keys: {
      type: 'object',
      required: ['p256dh', 'auth'],
      properties: { p256dh: { type: 'string' }, auth: { type: 'string' } },
    },
  },
} as const;

const refusal = {
  type: 'object',
  required: ['error', 'message'],
  properties: { error: { type: 'string' }, message: { type: 'string' } },
} as const;

/** Subscribed at once: the subscription's id, which the page keeps to turn the device off; a refusal is named by its rule. */
export const SubscribeToPushResSchema = {
  201: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
  401: {
    type: 'object',
    required: ['message'],
    properties: { error: { type: 'string' }, message: { type: 'string' } },
  },
  422: refusal,
} as const;

export const PushSubscriptionParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

export const UnsubscribeFromPushResSchema = {
  202: {
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

/** The key a browser subscribes with, null when Port Ouvert pushes nothing. */
export const GetPushKeyResSchema = {
  200: {
    type: 'object',
    required: ['publicKey'],
    properties: { publicKey: { type: ['string', 'null'] } },
  },
} as const;
