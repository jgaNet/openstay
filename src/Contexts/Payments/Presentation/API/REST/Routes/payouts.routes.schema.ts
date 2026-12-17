/** A payout account as a host reads it: its id, its status and the link to finish the onboarding at. */
const PayoutAccountSchema = {
  type: 'object',
  required: ['id', 'status', 'onboardingUrl'],
  properties: {
    id: { type: 'string' },
    status: { type: 'string' },
    onboardingUrl: { type: 'string' },
  },
} as const;

export const OpenPayoutAccountResSchema = {
  202: {
    description: 'Accepted: the account is the operation result at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

export const GetPayoutAccountResSchema = {
  200: PayoutAccountSchema,
} as const;

/**
 * The session of the Payouts page (the payouts-page storm): `embedded`, with the publishable key, the single-use client secret, when it
 * expires and the components it may show; or `link`, the provider's onboarding page.
 */
export const GetPayoutSessionResSchema = {
  200: {
    type: 'object',
    required: ['kind'],
    properties: {
      kind: { type: 'string', enum: ['embedded', 'link'] },
      publishableKey: { type: 'string' },
      clientSecret: { type: 'string' },
      expiresAt: { type: 'string' },
      components: { type: 'array', items: { type: 'string' } },
      url: { type: 'string' },
    },
  },
} as const;

/**
 * A payout as a host lists it: the bookings it pays for, the amount paid in cents, what it deducted of what the host owed (ADR 161), its
 * status and when the provider accepted it (ADR 37). A payout the provider said failed reads `failed`; the payout that gives way to it is
 * listed beside it (ADR 38).
 */
const PayoutViewSchema = {
  type: 'object',
  required: ['id', 'bookingIds', 'amount', 'deducted', 'currency', 'status', 'at'],
  properties: {
    id: { type: 'string' },
    bookingIds: { type: 'array', items: { type: 'string' } },
    amount: { type: 'number' },
    deducted: { type: 'number' },
    currency: { type: 'string' },
    status: { type: 'string', enum: ['pending', 'paid', 'failed'] },
    at: { type: 'string' },
  },
} as const;

/**
 * What a host owes Akoste in a currency (ADR 161): what is still owed, deducted from the next payouts, and each movement of it, the most
 * recent first: `incurred` by a refund after the booking's payout, `deducted` by a payout, `restored` or `cancelled` when a payout failed.
 */
const HostDebtViewSchema = {
  type: 'object',
  required: ['currency', 'owed', 'movements'],
  properties: {
    currency: { type: 'string' },
    owed: { type: 'number' },
    movements: {
      type: 'array',
      items: {
        type: 'object',
        required: ['kind', 'amount', 'bookingId', 'payoutId', 'at'],
        properties: {
          kind: { type: 'string', enum: ['incurred', 'deducted', 'restored', 'cancelled'] },
          amount: { type: 'number' },
          bookingId: { type: ['string', 'null'] },
          payoutId: { type: 'string' },
          at: { type: 'string' },
        },
      },
    },
  },
} as const;

/** The host's payouts, the most recent first, and what they owe Akoste per currency (ADR 161). */
export const GetMyPayoutsResSchema = {
  200: {
    type: 'object',
    required: ['items', 'debts'],
    properties: {
      items: { type: 'array', items: PayoutViewSchema },
      debts: { type: 'array', items: HostDebtViewSchema },
    },
  },
} as const;

/** A host sets how they are paid: `schedule`, and the `weekday` a weekly one is paid on. Which values are allowed is the domain's (ADR 49). */
export const SetPayoutScheduleBodySchema = {
  type: 'object',
  required: ['schedule'],
  properties: {
    schedule: { type: 'string' },
    weekday: { type: ['string', 'null'] },
  },
} as const;

export const SetPayoutScheduleResSchema = {
  202: {
    description: 'Accepted: the schedule is the operation result at GET /v1/operations/{operationId}',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
  },
} as const;

/** How a host is paid: `weekday` is null for a daily schedule (ADR 49). */
export const GetPayoutScheduleResSchema = {
  200: {
    type: 'object',
    required: ['schedule', 'weekday'],
    properties: {
      schedule: { type: 'string' },
      weekday: { type: ['string', 'null'] },
    },
  },
} as const;
