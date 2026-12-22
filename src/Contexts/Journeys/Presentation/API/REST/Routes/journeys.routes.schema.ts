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

export const ChooseJourneyListingBodySchema = {
  type: 'object',
  required: ['listingId'],
  properties: { listingId: { type: 'string', description: 'The listing chosen, by its id' } },
} as const;

export const NoteJourneyQuoteBodySchema = {
  type: 'object',
  required: ['quoteId'],
  properties: { quoteId: { type: 'string', description: 'The quote create_booking_quote answered, by its id' } },
} as const;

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

const ListingRead = {
  type: 'object',
  required: ['id', 'available', 'title', 'city', 'capacity', 'instantBooking'],
  properties: {
    id: { type: 'string' },
    available: { type: 'boolean' },
    title: { type: ['string', 'null'] },
    city: { type: ['string', 'null'] },
    capacity: { type: ['integer', 'null'] },
    instantBooking: { type: ['boolean', 'null'] },
  },
} as const;

const QuoteRead = {
  type: 'object',
  required: [
    'id',
    'listingId',
    'checkIn',
    'checkOut',
    'guests',
    'children',
    'total',
    'currency',
    'validUntil',
    'digest',
    'notedAtRevision',
    'current',
    'expired',
  ],
  properties: {
    id: { type: 'string' },
    listingId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'integer' },
    children: { type: 'integer' },
    total: { type: 'integer' },
    currency: { type: 'string' },
    validUntil: { type: 'string' },
    digest: { type: 'string' },
    notedAtRevision: { type: 'integer' },
    current: { type: 'boolean' },
    expired: { type: 'boolean' },
  },
} as const;

const BookingRead = {
  type: 'object',
  required: ['id', 'status', 'revision'],
  properties: { id: { type: 'string' }, status: { type: 'string' }, revision: { type: 'integer' } },
} as const;

/**
 * The arguments of a next step, by name, as the operation's tool takes them: a search's (city, checkIn, checkOut, guests, maxPrice,
 * currency), a quote's (listingId, checkIn, checkOut, guests, children), an approval's (operation, intentionId, digest, expiresAt, and
 * the operation's own arguments: the idempotencyKey), a booking's (bookingId). Each is listed, since an answer carries only what its
 * schema names.
 */
const StepArguments = {
  type: 'object',
  properties: {
    city: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: ['string', 'integer'] },
    maxPrice: { type: 'string' },
    currency: { type: 'string' },
    listingId: { type: 'string' },
    children: { type: 'integer' },
    operation: { type: 'string' },
    intentionId: { type: 'string' },
    digest: { type: 'string' },
    expiresAt: { type: 'string' },
    arguments: { type: 'object', properties: { idempotencyKey: { type: 'string' } } },
    bookingId: { type: 'string' },
  },
} as const;

const Step = {
  type: 'object',
  required: ['kind', 'operation', 'arguments', 'ask', 'why'],
  properties: {
    kind: { type: 'string' },
    operation: { type: ['string', 'null'] },
    arguments: nullable(StepArguments),
    ask: { type: 'array', items: { type: 'string' } },
    why: { type: 'string' },
  },
} as const;

/**
 * A journey as its owner reads it (ADR 195): what it keeps, and what its references are now, read from Listings and Booking at this
 * reading — the listing chosen, the quote noted (current when noted at this revision, expired past its validUntil), the booking made
 * with one of its keys — with where it stands (`phase`) and its one next step (`nextSteps`, none once abandoned).
 */
const JourneyView = {
  type: 'object',
  required: [
    'id',
    'kind',
    'revision',
    'status',
    'constraints',
    'startedAt',
    'changedAt',
    'phase',
    'listing',
    'quote',
    'bookingKey',
    'booking',
    'nextSteps',
  ],
  properties: {
    id: { type: 'string' },
    kind: { type: 'string' },
    revision: { type: 'integer' },
    status: { type: 'string' },
    constraints: ConstraintsView,
    startedAt: { type: 'string' },
    changedAt: { type: 'string' },
    phase: { type: 'string' },
    listing: nullable(ListingRead),
    quote: nullable(QuoteRead),
    bookingKey: { type: 'string' },
    booking: nullable(BookingRead),
    nextSteps: { type: 'array', items: Step },
  },
} as const;

export const GetJourneyResSchema = { 200: JourneyView, 401: Refused, 404: Refused } as const;

export const ListJourneysResSchema = { 200: { type: 'array', items: JourneyView }, 401: Refused } as const;
