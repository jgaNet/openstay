/** The shapes of the passport's routes (ADR 145). Only shapes: every value is the passport's to refuse (API-BODY-SHAPE). */
export const AcceptedResSchema = {
  202: {
    description: 'Accepted: the outcome is the operation result at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

export const DescribePassportBodySchema = {
  type: 'object',
  required: ['firstName', 'lastName', 'presentation', 'languages', 'city'],
  properties: {
    firstName: { type: 'string' },
    lastName: { type: 'string' },
    presentation: { type: 'string' },
    languages: { type: 'array', items: { type: 'string' } },
    city: { type: 'string' },
  },
} as const;

/** Each key an element of the passport, each value whether a host sees it; which keys exist is the passport's to say. */
export const SetPassportVisibilityBodySchema = {
  type: 'object',
  required: ['shown'],
  properties: { shown: { type: 'object', additionalProperties: { type: 'boolean' } } },
} as const;

export const SetTravelPreferencesBodySchema = {
  type: 'object',
  required: ['adults', 'children', 'pet', 'settings', 'currency'],
  properties: {
    adults: { type: 'number' },
    children: { type: 'number' },
    pet: { type: 'boolean' },
    settings: { type: 'array', items: { type: 'string' } },
    currency: { type: ['string', 'null'] },
  },
} as const;

/** A refusal answered at once, under the name of the rule that refused it. */
const NamedRefusalSchema = {
  type: 'object',
  properties: { error: { type: 'string' }, message: { type: 'string' } },
} as const;

/** The upload link of the passport's photo, as it is opened: the page it opens, and when it stops taking a photo. */
export const OpenPassportPhotoUploadLinkResultSchema = {
  type: 'object',
  required: ['url', 'expiresAt'],
  properties: {
    url: { type: 'string', description: 'The page where the photo is set from the device, without signing in' },
    expiresAt: {
      type: 'string',
      description: 'When the link stops taking a photo: thirty minutes after it was opened',
    },
  },
} as const;

export const OpenPassportPhotoUploadLinkResSchema = {
  200: OpenPassportPhotoUploadLinkResultSchema,
  401: NamedRefusalSchema,
  422: NamedRefusalSchema,
} as const;

/** The upload link as its page reads it: whether it takes a photo, until when, and whether one is set already. */
export const GetPassportPhotoUploadLinkResSchema = {
  200: {
    type: 'object',
    required: ['status', 'expiresAt', 'hasPhoto'],
    properties: {
      status: { type: 'string', enum: ['open', 'closed', 'expired'] },
      expiresAt: { type: ['string', 'null'] },
      hasPhoto: { type: 'boolean' },
    },
  },
  404: NamedRefusalSchema,
} as const;

/** The shape only (API-BODY-SHAPE): an address; whether Akoste may fetch it, and whether it holds a photo, is the operation's. */
export const SetPassportPhotoFromUrlBodySchema = {
  type: 'object',
  required: ['url'],
  properties: { url: { type: 'string' } },
} as const;

export const ReportPassportPhotoBodySchema = {
  type: 'object',
  required: ['reason'],
  properties: { reason: { type: 'string' } },
} as const;

const visas = {
  type: 'object',
  required: ['emailVerified', 'twoFactor'],
  properties: { emailVerified: { type: 'boolean' }, twoFactor: { type: 'boolean' } },
} as const;

/** The welcome stamp (ADR 145): the day it was stamped, `YYYY-MM-DD`; null while an account made before it is not stamped yet. */
const welcome = {
  anyOf: [{ type: 'object', required: ['on'], properties: { on: { type: 'string' } } }, { type: 'null' }],
} as const;

const photo = {
  type: 'object',
  required: ['id', 'url'],
  properties: { id: { type: 'string' }, url: { type: 'string' } },
} as const;

const stamps = {
  type: 'array',
  items: {
    type: 'object',
    required: ['bookingId', 'city', 'country', 'month', 'appreciation'],
    properties: {
      bookingId: { type: 'string' },
      city: { type: 'string' },
      country: { type: ['string', 'null'] },
      month: { type: 'string' },
      appreciation: { type: ['string', 'null'] },
    },
  },
} as const;

const refusal = {
  type: 'object',
  required: ['error', 'message'],
  properties: { error: { type: 'string' }, message: { type: 'string' } },
} as const;

/** The traveller's own passport: every element, which a host sees, the visas, the stamps and the preferences. */
export const GetMyPassportResSchema = {
  200: {
    type: 'object',
    required: [
      'accountId',
      'opened',
      'firstName',
      'lastName',
      'presentation',
      'languages',
      'city',
      'photo',
      'shown',
      'visas',
      'welcome',
      'stamps',
      'since',
      'preferences',
    ],
    properties: {
      accountId: { type: 'string' },
      opened: { type: 'boolean' },
      firstName: { type: 'string' },
      lastName: { type: 'string' },
      presentation: { type: 'string' },
      languages: { type: 'array', items: { type: 'string' } },
      city: { type: 'string' },
      photo: { anyOf: [photo, { type: 'null' }] },
      shown: { type: 'array', items: { type: 'string' } },
      visas,
      welcome,
      stamps,
      since: { type: ['string', 'null'] },
      preferences: {
        anyOf: [
          {
            type: 'object',
            required: ['adults', 'children', 'pet', 'settings', 'currency'],
            properties: {
              adults: { type: 'number' },
              children: { type: 'number' },
              pet: { type: 'boolean' },
              settings: { type: 'array', items: { type: 'string' } },
              currency: { type: ['string', 'null'] },
            },
          },
          { type: 'null' },
        ],
      },
    },
  },
  401: refusal,
  404: refusal,
} as const;

/** A traveller's passport as a host reads it: the name, the visas and the welcome stamp always, each other element only when shown. */
export const GetTravellerPassportResSchema = {
  200: {
    type: 'object',
    required: ['accountId', 'name', 'visas', 'welcome'],
    properties: {
      accountId: { type: 'string' },
      name: { type: ['string', 'null'] },
      visas,
      welcome,
      photo,
      presentation: { type: 'string' },
      languages: { type: 'array', items: { type: 'string' } },
      city: { type: 'string' },
      since: { type: ['string', 'null'] },
      stamps,
    },
  },
  401: refusal,
  403: refusal,
  404: refusal,
} as const;
