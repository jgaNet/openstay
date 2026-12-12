/**
 * The bodies and the query string are checked for their shape only: a day is text, and the range it makes is the
 * domain's to refuse, as the operation's error (for a block or a free) or a 400 that names the rule (for a read).
 */
const RangeProperties = {
  from: { type: 'string' },
  to: { type: 'string' },
} as const;

export const NightRangeBodySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: RangeProperties,
} as const;

/**
 * The restrictions of the nights of a range (the hotel-distribution storm), by shape only: whether the least number of nights is a whole
 * number from 1 to 365 is the domain's to refuse, as the operation's error. A restriction left out keeps what each night had.
 */
export const NightRestrictionsBodySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: {
    ...RangeProperties,
    minNightsFromArrival: { type: ['number', 'null'] },
    closedToArrival: { type: 'boolean' },
    closedToDeparture: { type: 'boolean' },
  },
} as const;

export const CalendarQuerySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: RangeProperties,
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

const AcceptedSchema = {
  type: 'object',
  required: ['operationId'],
  properties: { operationId: { type: 'string' } },
} as const;

export const ActionResSchema = {
  202: { ...AcceptedSchema, description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}' },
  401: RefusedSchema,
} as const;

export const GetCalendarResSchema = {
  200: {
    type: 'array',
    description: 'One night per entry, from the first night to the night before the last, in date order',
    items: {
      type: 'object',
      required: ['date', 'available', 'source'],
      properties: {
        date: { type: 'string' },
        available: { type: 'boolean' },
        // `import` when an outside calendar's event blocks the night (feature 96), `channel` when the channel manager closed it (the
        // hotel-distribution storm), null otherwise.
        source: { type: ['string', 'null'], enum: ['import', 'channel', null] },
        // Left out when the night restricts no stay (the hotel-distribution storm).
        restrictions: {
          type: 'object',
          required: ['minNightsFromArrival', 'closedToArrival', 'closedToDeparture'],
          properties: {
            minNightsFromArrival: { type: ['integer', 'null'] },
            closedToArrival: { type: 'boolean' },
            closedToDeparture: { type: 'boolean' },
          },
        },
      },
    },
  },
  400: { ...RefusedSchema, description: 'A range that makes no sense; the message names the rule it broke' },
  404: { ...RefusedSchema, description: 'No listing the caller can see has that id' },
} as const;

/** The shape only: a year is text, and whether it is four digits is the domain's to refuse (a 400 that names the rule). */
export const NightsBookedQuerySchema = {
  type: 'object',
  required: ['year'],
  properties: { year: { type: 'string' } },
} as const;

/** The nights a listing's confirmed bookings take in a year, and the cap its city sets on them: `cap` is null when none is set (feature 93). */
export const GetNightsBookedResSchema = {
  200: {
    type: 'object',
    required: ['year', 'nights', 'elsewhereNights', 'cap'],
    properties: {
      year: { type: 'integer' },
      nights: { type: 'integer' },
      elsewhereNights: {
        type: 'integer',
        description:
          'The nights booked elsewhere in the year and not here: the cap counts them beside the nights booked here',
      },
      cap: { type: ['integer', 'null'] },
    },
  },
  400: { ...RefusedSchema, description: 'A year that is not four digits; the message names the rule it broke' },
  401: RefusedSchema,
  404: { ...RefusedSchema, description: 'No listing the caller can see has that id' },
} as const;
