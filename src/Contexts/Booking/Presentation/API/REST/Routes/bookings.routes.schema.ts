import { NightlyPriceSchema } from './quotes.routes.schema';

/** The body is checked for its shape only: a quote id missing or not text is a 400. Whether the quote can be booked is the domain's. */
export const BookStayBodySchema = {
  type: 'object',
  required: ['quoteId'],
  properties: {
    quoteId: { type: 'string' },
    approvalId: {
      type: 'string',
      description:
        'The person’s approval of this quote (ADR 100), which a channel that requires one sends; whether it holds is the domain’s',
    },
    introduction: {
      type: 'string',
      description:
        'What the traveller writes to introduce themselves to the host: asked for a free stay and for an event venue, at most 2000 characters',
    },
    eventType: {
      type: 'string',
      description: 'At an event venue, the event it is asked for: one it takes, as GET /event-types names them',
    },
    source: {
      type: 'string',
      description:
        'Where the booking came from, for the host’s figures: hostPage, widget, search or link (none is a link); any other value is the operation’s error UnknownBookingSource. A booking made through an assistant is the assistant’s, whatever this says (the direct-channel storm)',
    },
  },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

export const BookStayResSchema = {
  202: {
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
    description: 'Accepted: the booking id is the operation result',
  },
  401: RefusedSchema,
} as const;

/** A cancellation is accepted at once; the outcome is followed at GET /v1/operations/{operationId}. */
export const CancelBookingResSchema = {
  202: {
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
  },
  401: RefusedSchema,
} as const;

/** The new dates of a confirmed booking: a check-in and a check-out that are text, whether the stay is given is the domain's. */
export const ChangeBookingDatesBodySchema = {
  type: 'object',
  required: ['checkIn', 'checkOut'],
  properties: {
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    approvalId: {
      type: 'string',
      description:
        'The person’s approval of this change (ADR 100), which a channel that requires one sends; whether it holds is the domain’s',
    },
  },
} as const;

/** The new dates, as the body of the change carries them: the shape only; whether the stay can be given is the domain's. */
export const DateChangePreviewQuerySchema = {
  type: 'object',
  required: ['checkIn', 'checkOut'],
  properties: { checkIn: { type: 'string' }, checkOut: { type: 'string' } },
} as const;

/** A change of dates is accepted at once; the outcome is followed at GET /v1/operations/{operationId}. */
export const ChangeBookingDatesResSchema = {
  202: {
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
  },
  401: RefusedSchema,
} as const;

/** A host's decision on a request: accepted at once; the outcome is followed at GET /v1/operations/{operationId}. */
export const DecideBookingRequestResSchema = {
  202: {
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
  },
  401: RefusedSchema,
} as const;

/** The house rules a booking kept from its quote: what is allowed, and the times of arrival and departure, as HH:MM. */
const HouseRulesSchema = {
  type: 'object',
  required: ['pets', 'smoking', 'events', 'checkInFrom', 'checkOutBefore'],
  properties: {
    pets: { type: 'boolean' },
    smoking: { type: 'boolean' },
    events: { type: 'boolean' },
    checkInFrom: { type: 'string' },
    checkOutBefore: { type: 'string' },
  },
} as const;

const LineSchema = {
  type: 'object',
  required: ['label', 'for', 'amount'],
  properties: {
    label: { type: 'string' },
    for: { type: 'string', enum: ['host', 'external', 'platform'] },
    amount: { type: 'number' },
  },
} as const;

const ContactSchema = {
  type: 'object',
  required: ['email'],
  properties: { email: { type: 'string', description: "The other party's email" } },
  description:
    "Only a booking confirmed, or cancelled once confirmed, and settled (its payment paid or declared, or a stay that owes nothing) has one: the other party's email",
} as const;

export const BookingSchema = {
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
    'currency',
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
    children: { type: 'number' },
    lines: { type: 'array', items: LineSchema },
    nightlyPrices: {
      type: 'array',
      items: NightlyPriceSchema,
      description: 'The price of each night, in date order, before any discount: they add up to the nights line',
    },
    total: { type: 'number' },
    currency: { type: 'string' },
    cancellationPolicy: { type: 'string' },
    houseRules: HouseRulesSchema,
    status: { type: 'string', enum: ['requested', 'confirmed', 'declined', 'expired', 'cancelled', 'lapsed'] },
    stay: {
      type: 'string',
      enum: ['upcoming', 'ongoing', 'past'],
      description:
        "Only the traveller's list (GET /bookings/mine) has one: the stay before its check-in, from it to the day before its check-out, or from its check-out on, on Akoste's date",
    },
    madeAt: {
      type: 'string',
      description: 'When the booking was made, an ISO instant; a list is ordered by it, the latest first',
    },
    paidAt: {
      type: ['string', 'null'],
      description:
        'When Payments said the booking was paid, an ISO instant; null until then (and for a stay that owes nothing)',
    },
    paidBy: {
      type: ['string', 'null'],
      enum: ['card', 'direct', null],
      description: 'How it was paid: by card through the provider, or directly to the host; null until it is paid',
    },
    expiresAt: { type: 'string', description: 'Only a request waiting for its host has one' },
    payment: {
      type: ['object', 'null'],
      required: ['status', 'amount', 'fee', 'verified', 'disputed', 'transfer'],
      properties: {
        status: {
          type: 'string',
          enum: ['due', 'pending', 'requires_action', 'paid', 'declared'],
          description:
            'Due until paid; pending while a payment is under way; requires_action while the traveller must act at the bank; declared when the host says it was paid directly, outside Akoste',
        },
        verified: {
          type: 'boolean',
          description: 'True only when the provider said the payment succeeded; a declared payment is never verified',
        },
        disputed: {
          type: 'boolean',
          description:
            "True while the traveller's bank disputes the payment; the host's payout is held until the dispute closes",
        },
        dispute: {
          type: 'object',
          required: ['outcome'],
          properties: {
            outcome: {
              type: 'string',
              enum: ['won', 'lost'],
              description: 'How the dispute closed: won lets the payout go ahead, lost takes the disputed amount back',
            },
          },
          description: 'Only once a dispute on the payment has closed',
        },
        amount: { type: 'number', description: 'What the booking owes, in cents' },
        fee: { type: 'number', description: "The provider's fee for the payment, in cents; 0 until it is paid" },
        actionUrl: {
          type: 'string',
          description: 'The page the traveller acts on; present only while the payment requires their action',
        },
        dueBy: {
          type: 'string',
          description: 'When the payment is due by, an ISO 8601 time; present once the booking is confirmed',
        },
        refunded: {
          type: 'number',
          description:
            'What has been refunded to the traveller so far, in cents; 0 until the provider says a refund was made',
        },
        transfer: {
          type: ['object', 'null'],
          required: ['status', 'proof', 'at'],
          properties: {
            status: {
              type: 'string',
              enum: ['proof-sent', 'confirmed-by-host', 'contested', 'unconfirmed'],
              description:
                'proof-sent while the host side checks; unconfirmed once nobody did in time; confirmed-by-host or contested once the host side said',
            },
            proof: {
              type: 'object',
              required: ['id', 'name', 'type', 'size'],
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                type: { type: 'string', description: 'application/pdf, image/jpeg or image/png' },
                size: { type: 'number', description: 'In bytes' },
              },
            },
            at: { type: 'string', description: 'When the proof was sent, an ISO 8601 time' },
          },
          description:
            "The traveller's proof of a direct transfer; null while none was sent. Never makes the payment verified",
        },
      },
      description:
        'The payment of the booking; null for a request still waiting for its host (single booking reads only)',
    },
    cancellation: {
      type: 'object',
      required: ['by', 'at', 'refundable'],
      properties: {
        by: {
          type: 'string',
          enum: ['traveller', 'host', 'platform'],
          description:
            'Who cancelled the booking: the traveller, the host, or the platform when the host was suspended',
        },
        at: { type: 'string', description: 'When it was cancelled, an ISO instant' },
        refundable: { type: 'number', description: 'What the cancellation owes back, in cents' },
      },
      description: 'Only a cancelled booking has one',
    },
    refund: {
      type: 'object',
      required: ['amount', 'status'],
      properties: {
        amount: { type: 'number', description: 'What is owed back, in cents' },
        status: {
          type: 'string',
          enum: ['owed', 'pending', 'refunded'],
          description:
            'Owed until Akoste asks the provider for it; pending while the provider refunds it; refunded once the provider says so',
        },
      },
      description: 'Only a cancelled booking has one',
    },
    contact: ContactSchema,
  },
} as const;

const HistoryEntrySchema = {
  type: 'object',
  required: ['status', 'by', 'at'],
  properties: {
    status: {
      type: 'string',
      enum: ['requested', 'confirmed', 'declined', 'expired', 'cancelled', 'lapsed', 'changed'],
      description:
        '`changed`: a confirmed booking the traveller moved to other dates; `lapsed`: a confirmed booking not paid by its deadline, by nobody',
    },
    by: { type: ['string', 'null'], description: 'The account that made the change, or null when nobody did' },
    at: { type: 'string', description: 'When the change happened, an ISO instant' },
  },
} as const;

export const GetBookingHistoryResSchema = {
  200: { type: 'array', items: HistoryEntrySchema, description: 'Oldest first' },
  401: RefusedSchema,
  404: { ...RefusedSchema, description: 'No booking the caller may read has that id' },
} as const;

/** One version of a booking's conditions: the conditions it was under, from `since`, brought by `by` (ADR 28). */
const ConditionsVersionSchema = {
  type: 'object',
  required: [
    'version',
    'since',
    'by',
    'checkIn',
    'checkOut',
    'guests',
    'lines',
    'nightlyPrices',
    'total',
    'currency',
    'cancellationPolicy',
    'houseRules',
  ],
  properties: {
    version: {
      type: 'integer',
      description: "From 1: the booking's own conditions, then one more for each change of dates",
    },
    since: { type: 'string', description: 'When this version began, an ISO instant' },
    by: {
      type: 'string',
      description: 'The account that brought it: the traveller who booked, or who changed the dates',
    },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'number' },
    children: { type: 'number' },
    lines: { type: 'array', items: LineSchema },
    nightlyPrices: { type: 'array', items: NightlyPriceSchema },
    total: { type: 'number' },
    currency: { type: 'string' },
    cancellationPolicy: { type: 'string' },
    houseRules: HouseRulesSchema,
  },
} as const;

export const GetBookingConditionsResSchema = {
  200: { type: 'array', items: ConditionsVersionSchema, description: 'Every version, oldest first' },
  401: RefusedSchema,
  404: { ...RefusedSchema, description: 'No booking the caller may read has that id' },
} as const;

/** The intention of a change of dates (ADR 100): the stay the booking would become, what it costs now, and the digest an approval binds to. */
export const DateChangePreviewResSchema = {
  200: {
    type: 'object',
    required: [
      'bookingId',
      'checkIn',
      'checkOut',
      'nights',
      'lines',
      'nightlyPrices',
      'total',
      'currency',
      'currentCheckIn',
      'currentCheckOut',
      'currentTotal',
      'difference',
      'digest',
    ],
    properties: {
      bookingId: { type: 'string' },
      checkIn: { type: 'string', description: 'The new check-in, YYYY-MM-DD' },
      checkOut: { type: 'string', description: 'The new check-out, YYYY-MM-DD' },
      nights: { type: 'number' },
      lines: { type: 'array', items: LineSchema },
      nightlyPrices: {
        type: 'array',
        items: NightlyPriceSchema,
        description: 'The price of each night of the new stay, in date order, before any discount',
      },
      total: { type: 'number', description: 'What the booking would cost, in cents' },
      currency: { type: 'string' },
      currentCheckIn: { type: 'string' },
      currentCheckOut: { type: 'string' },
      currentTotal: { type: 'number', description: 'What the booking costs now, in cents' },
      difference: {
        type: 'number',
        description: 'total minus currentTotal: what more, or less when negative, would be owed',
      },
      digest: {
        type: 'string',
        description:
          'What binds an approval of this change: a SHA-256 of the booking as it is, the new dates and the new total',
      },
    },
  },
  400: {
    type: 'object',
    required: ['error', 'message'],
    properties: { error: { type: 'string' }, message: { type: 'string' } },
  },
  401: RefusedSchema,
  404: RefusedSchema,
} as const;

export const GetBookingResSchema = {
  // A booking as its traveller or host reads it: the version of the terms it was made under, or null (request 98); what
  // cancelling it now would refund for the reader, and the digest an approval of that cancellation binds (ADR 100).
  200: {
    ...BookingSchema,
    required: [...BookingSchema.required, 'cancellationNow', 'digest'],
    properties: {
      ...BookingSchema.properties,
      termsVersion: { type: ['string', 'null'] },
      introduction: {
        type: ['string', 'null'],
        description: 'What the traveller wrote to introduce themselves to the host; null when they sent nothing',
      },
      event: {
        type: ['object', 'null'],
        description:
          "At an event venue, the event asked for: its type, the people received, those who sleep, and the deposit held on the traveller's card; null at a home",
        required: ['type', 'attendees', 'sleepers', 'deposit'],
        properties: {
          type: { type: 'string' },
          attendees: { type: 'integer' },
          sleepers: { type: 'integer' },
          deposit: { type: 'integer' },
        },
      },
      cancellationNow: {
        type: 'object',
        required: ['by', 'refundable'],
        properties: {
          by: {
            type: 'string',
            enum: ['traveller', 'host'],
            description: 'The reader, as the party that would cancel',
          },
          refundable: { type: 'number', description: 'What cancelling now would refund the traveller, in cents' },
        },
      },
      digest: {
        type: 'string',
        description:
          'What binds an approval of this cancellation by the reader (ADR 100): a SHA-256 of the booking and cancellationNow',
      },
    },
  },
  401: RefusedSchema,
  403: RefusedSchema,
  404: { ...RefusedSchema, description: 'No booking the caller may read has that id' },
} as const;

export const ListBookingsResSchema = {
  200: { type: 'array', items: BookingSchema },
  401: RefusedSchema,
  403: RefusedSchema,
  404: { ...RefusedSchema, description: 'No listing of the caller has that id' },
} as const;

export const ConfirmArrivalResSchema = {
  202: {
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
  },
  401: RefusedSchema,
} as const;

const ArrivalSettledSchema = {
  type: ['object', 'null'],
  required: ['how', 'at'],
  properties: {
    how: { type: 'string', enum: ['confirmed', 'presumed'] },
    at: { type: 'string', description: 'When the arrival was settled, an ISO instant' },
  },
  description:
    'How the arrival was settled: confirmed by the traveller, or presumed 24 hours after the arrival time; null while it is not',
} as const;

export const GetArrivalInstructionsResSchema = {
  200: {
    type: 'object',
    required: [
      'bookingId',
      'checkIn',
      'arrivesAt',
      'timeZone',
      'instructions',
      'localTips',
      'arrival',
      'confirmable',
      'digest',
    ],
    properties: {
      bookingId: { type: 'string' },
      checkIn: { type: 'string', description: 'The check-in day, YYYY-MM-DD' },
      arrivesAt: {
        type: 'string',
        description: 'When the traveller may arrive, an ISO instant: the check-in day at the hour the house rules give',
      },
      timeZone: { type: 'string', description: "The listing's time zone, from the tz database (Europe/Paris)" },
      instructions: {
        type: ['string', 'null'],
        description: 'What the traveller needs to get in, or null when the host wrote none',
      },
      localTips: {
        type: ['string', 'null'],
        description:
          'The host’s local tips (restaurants, transport, what to see nearby), to share before the trip, or null when the host wrote none',
      },
      arrival: ArrivalSettledSchema,
      confirmable: { type: 'boolean', description: 'Whether the reader may confirm the arrival now' },
      digest: {
        type: 'string',
        description:
          'What binds an approval to confirming this arrival as it stands (ADR 100): request_approval is asked with it',
      },
    },
  },
  401: RefusedSchema,
  403: {
    type: 'object',
    properties: { error: { type: 'string' }, message: { type: 'string' } },
    description:
      'ArrivalInstructionsNotYet: the traveller reads them once the booking is paid, from the day before the arrival',
  },
  404: { ...RefusedSchema, description: 'No booking the caller may read has that id' },
} as const;
