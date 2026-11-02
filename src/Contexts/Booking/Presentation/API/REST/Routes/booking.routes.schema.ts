import { HouseRulesSchema } from '@Contexts/Booking/Presentation/API/REST/Routes/houseRules.schema';
import { NightlyPricesSchema } from '@Contexts/Booking/Presentation/API/REST/Routes/nightlyPrices.schema';

// The shapes of the body and the answers, by type and by required fields only: whether a quote may be booked, or a key
// is usable, is the domain's to refuse, with its own name, not the schema's.

export const BookBodySchema = {
  type: 'object',
  required: ['quoteId'],
  properties: { quoteId: { type: 'string' } },
};

export const ChangeDatesBodySchema = {
  type: 'object',
  required: ['checkIn', 'checkOut'],
  properties: { checkIn: { type: 'string' }, checkOut: { type: 'string' } },
};

export const BookingIdResSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
};

export const BookingHistoryResSchema = {
  type: 'array',
  items: {
    type: 'object',
    required: ['status', 'by', 'at'],
    properties: {
      status: {
        type: 'string',
        enum: ['requested', 'confirmed', 'declined', 'expired', 'cancelled', 'lapsed', 'changed'],
      },
      by: { type: ['string', 'null'] },
      at: { type: 'string' },
    },
  },
};

/** The versions of a booking's conditions, oldest first: each with when it began, who brought it in, and what it was. */
export const BookingConditionsResSchema = {
  type: 'array',
  items: {
    type: 'object',
    required: [
      'version',
      'since',
      'by',
      'checkIn',
      'checkOut',
      'guests',
      'lines',
      'total',
      'cancellationPolicy',
      'houseRules',
    ],
    properties: {
      version: { type: 'number' },
      since: { type: 'string' },
      by: { type: 'string' },
      checkIn: { type: 'string' },
      checkOut: { type: 'string' },
      guests: { type: 'number' },
      lines: {
        type: 'array',
        items: {
          type: 'object',
          required: ['label', 'for', 'amount'],
          properties: {
            label: { type: 'string' },
            for: { type: 'string', enum: ['host', 'external', 'platform'] },
            amount: { type: 'number' },
          },
        },
      },
      total: { type: 'number' },
      cancellationPolicy: { type: 'string' },
      houseRules: HouseRulesSchema,
    },
  },
};

export const BookingResSchema = {
  type: 'object',
  required: [
    'id',
    'listingId',
    'travellerId',
    'hostId',
    'checkIn',
    'checkOut',
    'guests',
    'lines',
    'nightlyPrices',
    'total',
    'cancellationPolicy',
    'houseRules',
    'status',
  ],
  properties: {
    id: { type: 'string' },
    listingId: { type: 'string' },
    travellerId: { type: 'string' },
    hostId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'number' },
    nightlyPrices: NightlyPricesSchema,
    lines: {
      type: 'array',
      items: {
        type: 'object',
        required: ['label', 'for', 'amount'],
        properties: {
          label: { type: 'string' },
          for: { type: 'string', enum: ['host', 'external', 'platform'] },
          amount: { type: 'number' },
        },
      },
    },
    total: { type: 'number' },
    cancellationPolicy: { type: 'string' },
    houseRules: HouseRulesSchema,
    status: { type: 'string', enum: ['requested', 'confirmed', 'declined', 'expired', 'cancelled', 'lapsed'] },
    expiresAt: { type: 'string' },
    payment: {
      type: ['object', 'null'],
      required: ['status', 'verified', 'amount', 'fee', 'refunded'],
      properties: {
        status: { type: 'string', enum: ['due', 'pending', 'requires_action', 'paid', 'declared'] },
        verified: { type: 'boolean' },
        amount: { type: 'number' },
        fee: { type: 'number' },
        refunded: { type: 'number' },
        actionUrl: { type: 'string' },
        dueBy: { type: 'string' },
        disputed: { type: 'boolean' },
        dispute: {
          type: 'object',
          required: ['outcome'],
          properties: { outcome: { type: 'string', enum: ['won', 'lost'] } },
        },
      },
    },
    cancellation: {
      type: 'object',
      required: ['by', 'at', 'refundable'],
      properties: {
        by: { type: 'string', enum: ['traveller', 'host'] },
        at: { type: 'string' },
        refundable: { type: 'number' },
      },
    },
    refund: {
      type: 'object',
      required: ['amount', 'status'],
      properties: {
        amount: { type: 'number' },
        status: { type: 'string', enum: ['owed', 'pending', 'refunded'] },
      },
    },
    contact: {
      type: 'object',
      required: ['email'],
      properties: { email: { type: 'string' } },
    },
  },
};

export const BookingListResSchema = {
  type: 'array',
  items: BookingResSchema,
};
