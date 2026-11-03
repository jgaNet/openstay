const RefusedSchema = {
  description: 'Refused',
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

export const OperationAcceptedSchema = {
  202: {
    description: 'Accepted',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

export const PayoutAccountResSchema = {
  200: {
    description: 'Success',
    type: 'object',
    required: ['id', 'status', 'onboardingUrl'],
    properties: {
      id: { type: 'string' },
      status: { type: 'string' },
      onboardingUrl: { type: 'string' },
    },
  },
  401: RefusedSchema,
  404: RefusedSchema,
} as const;

/** The shape of a provider webhook: which events are acted on, and what their data holds, is the domain's to decide. */
export const WebhookBodySchema = {
  type: 'object',
  required: ['id', 'type', 'created', 'data'],
  properties: {
    id: { type: 'string' },
    type: { type: 'string' },
    created: { type: 'number' },
    data: { type: 'object' },
  },
} as const;

/** A host's refund of a paid booking: its amount and its reason are read as sent; whether they are allowed is the domain's (ADR 36). */
/** A host's schedule of payouts (feature 47): `weekday` is required for a weekly schedule, which the domain checks, not the body. */
export const SetPayoutScheduleBodySchema = {
  type: 'object',
  required: ['schedule'],
  properties: { schedule: { type: 'string' }, weekday: { type: ['string', 'null'] } },
} as const;

export const PayoutScheduleResSchema = {
  200: {
    description: 'Success',
    type: 'object',
    required: ['schedule', 'weekday'],
    properties: { schedule: { type: 'string' }, weekday: { type: ['string', 'null'] } },
  },
} as const;

export const RefundBodySchema = {
  type: 'object',
  required: ['amount', 'reason'],
  properties: { amount: { type: 'number' }, reason: { type: 'string' } },
} as const;

/** A booking's refunds, oldest first (ADR 36). `by` is the account that refunded, and null for a refund OpenStay owes on its own. */
export const BookingRefundsResSchema = {
  200: {
    description: 'Success',
    type: 'array',
    items: {
      type: 'object',
      required: ['id', 'amount', 'reason', 'by', 'status', 'at'],
      properties: {
        id: { type: 'string' },
        amount: { type: 'number' },
        reason: { type: 'string' },
        by: { type: ['string', 'null'] },
        status: { type: 'string', enum: ['owed', 'pending', 'refunded'] },
        at: { type: 'string' },
      },
    },
  },
  401: RefusedSchema,
  404: RefusedSchema,
} as const;

export const PayoutsResSchema = {
  200: {
    description: 'Success',
    type: 'array',
    items: {
      type: 'object',
      required: ['id', 'bookingIds', 'amount', 'status', 'at'],
      properties: {
        id: { type: 'string' },
        bookingIds: { type: 'array', items: { type: 'string' } },
        amount: { type: 'integer' },
        status: { type: 'string' },
        at: { type: 'string' },
      },
    },
  },
  401: RefusedSchema,
} as const;

/** A traveller's receipts: the number, the kind, the booking, the amount in cents (positive) and when the provider confirmed it (feature 46). */
export const ReceiptsResSchema = {
  200: {
    description: 'Success',
    type: 'array',
    items: {
      type: 'object',
      required: ['number', 'kind', 'bookingId', 'amount', 'at'],
      properties: {
        number: { type: 'integer' },
        kind: { type: 'string' },
        bookingId: { type: 'string' },
        amount: { type: 'integer' },
        at: { type: 'string' },
      },
    },
  },
  401: RefusedSchema,
} as const;

/** The shapes only: which days a statement may cover (a real day, at least one, at most 365) is the domain's to refuse (feature 35). */
export const StatementQuerySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: {
    from: { type: 'string' },
    to: { type: 'string' },
  },
} as const;

export const StatementResSchema = {
  200: {
    description: 'Success',
    type: 'object',
    required: ['lines', 'balance'],
    properties: {
      lines: {
        type: 'array',
        items: {
          type: 'object',
          required: ['at', 'type', 'bookingId', 'amount'],
          properties: {
            at: { type: 'string' },
            type: { type: 'string' },
            bookingId: { type: 'string' },
            amount: { type: 'integer' },
          },
        },
      },
      balance: { type: 'integer' },
    },
  },
  400: RefusedSchema,
  401: RefusedSchema,
} as const;

export const ReconciliationQuerySchema = {
  type: 'object',
  required: ['date'],
  properties: { date: { type: 'string' } },
} as const;

const ReconciliationRefusedSchema = {
  description: 'Refused',
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

/** The reconciliation of a day for an administrator (ADR 41): a count of the pairs that agree, and every mismatch. */
export const ReconciliationResSchema = {
  200: {
    description: 'Success',
    type: 'object',
    required: ['date', 'matched', 'mismatches'],
    properties: {
      date: { type: 'string' },
      matched: { type: 'integer' },
      mismatches: {
        type: 'array',
        items: {
          type: 'object',
          required: ['type', 'reference', 'provider', 'openstay'],
          properties: {
            type: { type: 'string' },
            reference: { type: 'string' },
            provider: { type: ['integer', 'null'] },
            openstay: { type: ['integer', 'null'] },
          },
        },
      },
    },
  },
  400: ReconciliationRefusedSchema,
  401: ReconciliationRefusedSchema,
  403: ReconciliationRefusedSchema,
  503: ReconciliationRefusedSchema,
} as const;

/** A host's tourist tax query: one month, YYYY-MM (feature 38). The shape only: a real month is the domain's to decide. */
export const TouristTaxQuerySchema = {
  type: 'object',
  required: ['month'],
  properties: {
    month: { type: 'string' },
  },
} as const;

/** A host's earnings query: one year, YYYY (feature 48). The shape only: a real year is the domain's to decide. */
export const EarningsQuerySchema = {
  type: 'object',
  required: ['year'],
  properties: {
    year: { type: 'string' },
  },
} as const;

/** The earnings by month: only the months with a movement, in order, each amount in cents and positive (feature 48). */
export const EarningsResSchema = {
  200: {
    description: 'Success',
    type: 'array',
    items: {
      type: 'object',
      required: ['month', 'charged', 'fees', 'refunded', 'paidOut'],
      properties: {
        month: { type: 'string' },
        charged: { type: 'integer' },
        fees: { type: 'integer' },
        refunded: { type: 'integer' },
        paidOut: { type: 'integer' },
      },
    },
  },
  400: RefusedSchema,
  401: RefusedSchema,
} as const;

/** The tourist tax collected per city over the month: only the cities that collected something, in alphabetical order (feature 38). */
export const TouristTaxResSchema = {
  200: {
    description: 'Success',
    type: 'array',
    items: {
      type: 'object',
      required: ['city', 'collected'],
      properties: {
        city: { type: 'string' },
        collected: { type: 'integer' },
      },
    },
  },
} as const;
