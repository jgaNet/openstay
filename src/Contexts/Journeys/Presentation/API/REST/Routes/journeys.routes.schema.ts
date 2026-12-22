/**
 * The shapes of the journeys' routes (ADR 195). A body is refused by the transport for its shape only (API-BODY-SHAPE): which values
 * are allowed — a label's length, a day, a count, an amount, a currency, what a budget bounds — is the journey's to decide, and its
 * refusal is named.
 */
const Refused = { type: 'object', properties: { message: { type: 'string' }, error: { type: 'string' } } } as const;

const nullable = <T>(schema: T) => ({ anyOf: [schema, { type: 'null' }] }) as const;

const PlaceSchema = {
  type: 'object',
  required: ['label'],
  properties: {
    label: { type: 'string' },
    latitude: { type: ['number', 'null'] },
    longitude: { type: ['number', 'null'] },
  },
} as const;

const DatesSchema = {
  type: 'object',
  required: ['checkIn', 'checkOut'],
  properties: { checkIn: { type: 'string' }, checkOut: { type: 'string' } },
} as const;

const PartySchema = {
  type: 'object',
  required: ['adults'],
  properties: { adults: { type: 'integer' }, children: { type: ['integer', 'null'] } },
} as const;

const BudgetSchema = {
  type: 'object',
  required: ['amount', 'currency'],
  properties: {
    amount: { type: 'integer' },
    currency: { type: 'string' },
    basis: { type: ['string', 'null'] },
    feesIncluded: { type: ['boolean', 'null'] },
  },
} as const;

/** Each part may be left out, or sent as `null`: on a start both say it is not given; on a change, `null` clears it. */
const ConstraintsProperties = {
  place: nullable(PlaceSchema),
  dates: nullable(DatesSchema),
  party: nullable(PartySchema),
  budget: nullable(BudgetSchema),
} as const;

export const JourneyParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

export const StartBookingJourneyBodySchema = { type: 'object', properties: ConstraintsProperties } as const;

export const ChangeJourneyConstraintsBodySchema = { type: 'object', properties: ConstraintsProperties } as const;

const ConstraintsView = {
  type: 'object',
  required: ['place', 'dates', 'party', 'budget'],
  properties: {
    place: nullable({
      type: 'object',
      required: ['label', 'latitude', 'longitude'],
      properties: {
        label: { type: 'string' },
        latitude: { type: ['number', 'null'] },
        longitude: { type: ['number', 'null'] },
      },
    }),
    dates: nullable({
      type: 'object',
      required: ['checkIn', 'checkOut'],
      properties: { checkIn: { type: 'string' }, checkOut: { type: 'string' } },
    }),
    party: nullable({
      type: 'object',
      required: ['adults', 'children'],
      properties: { adults: { type: 'integer' }, children: { type: 'integer' } },
    }),
    budget: nullable({
      type: 'object',
      required: ['amount', 'currency', 'basis', 'feesIncluded'],
      properties: {
        amount: { type: 'integer' },
        currency: { type: 'string' },
        basis: { type: ['string', 'null'] },
        feesIncluded: { type: ['boolean', 'null'] },
      },
    }),
  },
} as const;

/** A journey as its owner reads it: no phase and no next step yet, which the owning contexts' ports will bring (ADR 195). */
const JourneyView = {
  type: 'object',
  required: ['id', 'kind', 'revision', 'status', 'constraints', 'startedAt', 'changedAt'],
  properties: {
    id: { type: 'string' },
    kind: { type: 'string' },
    revision: { type: 'integer' },
    status: { type: 'string' },
    constraints: ConstraintsView,
    startedAt: { type: 'string' },
    changedAt: { type: 'string' },
  },
} as const;

export const GetJourneyResSchema = { 200: JourneyView, 401: Refused, 404: Refused } as const;

export const ListJourneysResSchema = { 200: { type: 'array', items: JourneyView }, 401: Refused } as const;
