import { OUTSIDE_CHANNELS } from '@Contexts/Booking/Domain/OutsideStay/OutsideChannel';

/**
 * The bodies are checked for their shape only (API-BODY-SHAPE): each field the host completes is optional and of its type, or null to
 * clear it. Whether a channel is one of the list, a name, a number of guests, an amount, a currency or the notes are allowed is the
 * domain's to refuse, by the rule's name, as the operation's error (the outside-stays storm).
 */
const DetailsProperties = {
  channel: { type: ['string', 'null'], description: `One of ${OUTSIDE_CHANNELS.join(', ')}` },
  guestName: { type: ['string', 'null'] },
  guests: { type: ['number', 'null'] },
  amount: { type: ['number', 'null'], description: "In the currency's minor unit" },
  currency: { type: ['string', 'null'], description: 'ISO 4217: CHF, EUR, GBP or JPY' },
  notes: { type: ['string', 'null'] },
} as const;

export const RecordOutsideStayBodySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: {
    from: { type: 'string', description: 'The first night, YYYY-MM-DD' },
    to: { type: 'string', description: 'The day after the last night, YYYY-MM-DD' },
    ...DetailsProperties,
  },
} as const;

export const CompleteOutsideStayBodySchema = {
  type: 'object',
  properties: DetailsProperties,
} as const;

export const SetChannelTouristTaxBodySchema = {
  type: 'object',
  required: ['collects'],
  properties: {
    collects: { type: 'boolean', description: 'Whether the channel collects the tourist tax for the host' },
  },
} as const;

/** A year as a host asks for it, written YYYY, as the host's earnings are; and, for the earnings, one currency. Shape only. */
export const OutsideEarningsQuerySchema = {
  type: 'object',
  required: ['year'],
  properties: { year: { type: 'string' }, currency: { type: 'string' } },
} as const;

export const TouristTaxToDeclareQuerySchema = {
  type: 'object',
  required: ['year'],
  properties: { year: { type: 'string' } },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

export const OutsideStayActionResSchema = {
  202: {
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
  },
  401: RefusedSchema,
} as const;

/** A stay taken elsewhere as its listing's host side reads it; the fields the host completes are null until said. */
export const OutsideStaySchema = {
  type: 'object',
  required: [
    'id',
    'listingId',
    'source',
    'checkIn',
    'checkOut',
    'nights',
    'channel',
    'guestName',
    'guests',
    'amount',
    'currency',
    'notes',
    'status',
    'stayed',
    'guestErased',
  ],
  properties: {
    id: { type: 'string' },
    listingId: { type: 'string' },
    source: {
      type: 'string',
      enum: ['imported', 'recorded'],
      description: 'imported: an event of an outside calendar; recorded: by the host, by hand',
    },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    nights: { type: 'integer' },
    channel: { type: ['string', 'null'], enum: [...OUTSIDE_CHANNELS, null] },
    guestName: { type: ['string', 'null'], description: 'Erased three years after the stay ended' },
    guests: { type: ['integer', 'null'] },
    amount: { type: ['integer', 'null'] },
    currency: { type: ['string', 'null'] },
    notes: { type: ['string', 'null'] },
    status: {
      type: 'string',
      enum: ['active', 'ended', 'cancelled'],
      description: 'ended: its event left its calendar; cancelled: by its host (recorded by hand only)',
    },
    stayed: { type: 'boolean', description: 'Whether it counts in the figures: it stands, or it was stayed' },
    guestErased: { type: 'boolean' },
  },
} as const;

export const GetOutsideStaysResSchema = {
  200: { type: 'array', description: 'The stays taken elsewhere at the listing, by arrival', items: OutsideStaySchema },
  401: RefusedSchema,
  404: { ...RefusedSchema, description: 'No listing the caller can read has that id' },
} as const;

const NotAHostSchema = {
  400: { ...RefusedSchema, description: 'A year or a currency that is not one; the message names the rule it broke' },
  401: RefusedSchema,
  403: { ...RefusedSchema, description: 'The account is not a host' },
} as const;

export const GetChannelTouristTaxesResSchema = {
  200: {
    type: 'array',
    description: 'Every channel, in the list order, with whether it collects the tourist tax for the host',
    items: {
      type: 'object',
      required: ['channel', 'collects'],
      properties: { channel: { type: 'string', enum: [...OUTSIDE_CHANNELS] }, collects: { type: 'boolean' } },
    },
  },
  401: RefusedSchema,
  403: NotAHostSchema[403],
} as const;

export const GetOutsideEarningsResSchema = {
  200: {
    type: 'array',
    description:
      'What the host said the stays taken elsewhere were let for, by arrival month and currency; never what Port Ouvert moved',
    items: {
      type: 'object',
      required: ['month', 'currency', 'amount', 'stays'],
      properties: {
        month: { type: 'string' },
        currency: { type: 'string' },
        amount: { type: 'number' },
        stays: { type: 'integer' },
      },
    },
  },
  ...NotAHostSchema,
} as const;

export const GetTouristTaxToDeclareResSchema = {
  200: {
    type: 'array',
    description:
      "The nights of the stays taken elsewhere whose channel does not collect the tourist tax, per city and month, with the amount at the city's rate",
    items: {
      type: 'object',
      required: ['city', 'month', 'nights', 'guestNights', 'currency', 'amount'],
      properties: {
        city: { type: 'string' },
        month: { type: 'string' },
        nights: { type: 'integer' },
        guestNights: { type: 'integer' },
        currency: { type: 'string' },
        amount: { type: 'number' },
      },
    },
  },
  ...NotAHostSchema,
} as const;
