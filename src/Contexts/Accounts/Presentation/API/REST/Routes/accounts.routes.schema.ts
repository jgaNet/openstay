// The shapes only: which values are allowed is the domain's to refuse, behind the 202 (API-BODY-SHAPE).

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

export const SignUpBodySchema = {
  type: 'object',
  required: ['email', 'password', 'roles'],
  properties: {
    email: { type: 'string' },
    password: { type: 'string' },
    roles: { type: 'array', items: { type: 'string' } },
  },
} as const;

export const SignInBodySchema = {
  type: 'object',
  required: ['email', 'password'],
  properties: {
    email: { type: 'string' },
    password: { type: 'string' },
  },
} as const;

export const SignUpResSchema = {
  202: {
    description: 'Accepted: the outcome is read at GET /v1/operations/:operationId',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string', format: 'uuid' } },
  },
  400: RefusedSchema,
} as const;

export const SignInResSchema = {
  200: {
    description: 'Success',
    type: 'object',
    required: ['token'],
    properties: { token: { type: 'string' } },
  },
  400: RefusedSchema,
  401: RefusedSchema,
} as const;

export const MeResSchema = {
  200: {
    description: 'Success',
    type: 'object',
    required: ['id', 'email', 'roles'],
    properties: {
      id: { type: 'string' },
      email: { type: 'string' },
      roles: { type: 'array', items: { type: 'string' } },
    },
  },
  401: RefusedSchema,
  404: RefusedSchema,
} as const;

// The export (feature 49) lists every field it may show, and only those: the response serializer drops any other, so a field the
// export must never show, a password or a host's contact, has no place here.
const LineSchema = {
  type: 'object',
  properties: {
    label: { type: 'string' },
    for: { type: 'string' },
    amount: { type: 'number' },
  },
} as const;

const HouseRulesSchema = {
  type: 'object',
  properties: {
    pets: { type: 'boolean' },
    smoking: { type: 'boolean' },
    events: { type: 'boolean' },
    checkInFrom: { type: 'string' },
    checkOutBefore: { type: 'string' },
  },
} as const;

const NightSchema = {
  type: 'object',
  properties: { date: { type: 'string' }, price: { type: 'number' } },
} as const;

const ConditionsSchema = {
  type: 'object',
  properties: {
    version: { type: 'integer' },
    since: { type: 'string' },
    by: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'integer' },
    lines: { type: 'array', items: LineSchema },
    total: { type: 'number' },
    cancellationPolicy: { type: 'string' },
    houseRules: HouseRulesSchema,
  },
} as const;

const BookingSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    listingId: { type: 'string' },
    hostId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'integer' },
    lines: { type: 'array', items: LineSchema },
    total: { type: 'number' },
    nightlyPrices: { type: 'array', items: NightSchema },
    cancellationPolicy: { type: 'string' },
    houseRules: HouseRulesSchema,
    status: { type: 'string' },
    expiresAt: { type: ['string', 'null'] },
    paymentDueBy: { type: 'string' },
    cancellation: {
      type: 'object',
      properties: { by: { type: 'string' }, at: { type: 'string' }, refundable: { type: 'number' } },
    },
    refund: {
      type: 'object',
      properties: { amount: { type: 'number' }, status: { type: 'string' } },
    },
    history: {
      type: 'array',
      items: {
        type: 'object',
        properties: { status: { type: 'string' }, by: { type: ['string', 'null'] }, at: { type: 'string' } },
      },
    },
    conditions: { type: 'array', items: ConditionsSchema },
  },
} as const;

const QuoteSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    listingId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'integer' },
    nights: { type: 'integer' },
    lines: { type: 'array', items: LineSchema },
    total: { type: 'number' },
    nightlyPrices: { type: 'array', items: NightSchema },
    cancellationPolicy: { type: 'string' },
    houseRules: HouseRulesSchema,
    validUntil: { type: 'string' },
    code: { type: ['string', 'null'] },
  },
} as const;

export const ExportMyDataResSchema = {
  200: {
    description: 'Everything OpenStay holds about the signed-in account',
    type: 'object',
    required: ['account', 'bookings', 'quotes', 'holds', 'favourites', 'receipts'],
    properties: {
      account: {
        type: 'object',
        required: ['id', 'email', 'roles'],
        properties: {
          id: { type: 'string' },
          email: { type: 'string' },
          roles: { type: 'array', items: { type: 'string' } },
        },
      },
      bookings: { type: 'array', items: BookingSchema },
      quotes: { type: 'array', items: QuoteSchema },
      holds: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            listingId: { type: 'string' },
            checkIn: { type: 'string' },
            checkOut: { type: 'string' },
            guests: { type: 'integer' },
            expiresAt: { type: 'string' },
          },
        },
      },
      favourites: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            title: { type: 'string' },
            city: { type: 'string' },
            nightlyPrice: { type: 'number' },
            status: { type: 'string' },
          },
        },
      },
      receipts: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            number: { type: 'integer' },
            kind: { type: 'string' },
            bookingId: { type: 'string' },
            amount: { type: 'number' },
            at: { type: 'string' },
          },
        },
      },
    },
  },
  401: RefusedSchema,
  404: RefusedSchema,
} as const;

/** Closing an account is a command: accepted, and its outcome read at the operation (feature 50). */
export const CloseMyAccountResSchema = {
  202: {
    description: 'Accepted: the outcome is read at GET /v1/operations/:operationId',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string', format: 'uuid' } },
  },
} as const;
