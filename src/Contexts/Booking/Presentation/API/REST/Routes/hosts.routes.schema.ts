import { BookingSchema } from '@Contexts/Booking/Presentation/API/REST/Routes/bookings.routes.schema';
import { OutsideStaySchema } from '@Contexts/Booking/Presentation/API/REST/Routes/outside-stays.routes.schema';

/** A range of nights: from the first night, up to the day after the last (not included). Shape only; the domain refuses a range that makes no sense. */
export const HostRangeQuerySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: { from: { type: 'string' }, to: { type: 'string' } },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

const RefusedRangeSchema = {
  400: { ...RefusedSchema, description: 'A range that makes no sense; the message names the rule it broke' },
  401: RefusedSchema,
  403: { ...RefusedSchema, description: 'The account is not a host' },
} as const;

/**
 * One entry of a host's bookings: a booking made on Akoste (`elsewhere: false`) or a stay taken elsewhere (`elsewhere: true`, the
 * outside-stays storm). One object whose properties are both shapes' — a field the two share and shape alike once, one they shape
 * differently as either — so every reader of the list, a view that leaves a field out included, reads its fields where they are.
 * What both carry is required; the rest is there for the entries of its kind.
 */
type Properties = Record<string, unknown>;
const mergedProperties = (a: Properties, b: Properties): Properties =>
  Object.fromEntries(
    [...new Set([...Object.keys(a), ...Object.keys(b)])].map(key => {
      if (!(key in a)) return [key, b[key]];
      if (!(key in b) || JSON.stringify(a[key]) === JSON.stringify(b[key])) return [key, a[key]];
      return [key, { anyOf: [a[key], b[key]] }];
    }),
  );

export const HostBookingEntrySchema = {
  type: 'object',
  required: [
    ...BookingSchema.required.filter(key => (OutsideStaySchema.required as readonly string[]).includes(key)),
    'elsewhere',
  ],
  properties: {
    ...mergedProperties(BookingSchema.properties, OutsideStaySchema.properties),
    elsewhere: { type: 'boolean', description: 'false: a booking made on Akoste; true: a stay taken elsewhere' },
  },
} as const;

export const ListHostBookingsResSchema = {
  200: {
    type: 'array',
    description:
      'Requested and confirmed bookings, and the stays taken elsewhere, each marked by `elsewhere`, by check-in date, then listing id, then id',
    items: HostBookingEntrySchema,
  },
  ...RefusedRangeSchema,
} as const;

/** The host's day (the host-today storm): each list of stays in the shape of the host's bookings, the requests as bookings. */
export const GetHostDayResSchema = {
  200: {
    type: 'object',
    required: ['day', 'arrivals', 'departures', 'staying', 'requests', 'coming'],
    properties: {
      day: { type: 'string', description: 'OpenStay’s day, YYYY-MM-DD' },
      arrivals: {
        type: 'array',
        description: 'The stays that arrive today, by listing, then id',
        items: HostBookingEntrySchema,
      },
      departures: {
        type: 'array',
        description: 'The stays that leave today, by listing, then id',
        items: HostBookingEntrySchema,
      },
      staying: {
        type: 'array',
        description: 'The stays under way, neither arriving nor leaving today, by check-out, then listing, then id',
        items: HostBookingEntrySchema,
      },
      requests: {
        type: 'array',
        description:
          'The requests waiting for the host’s answer, whatever their dates, the one that lapses first first',
        items: BookingSchema,
      },
      coming: {
        type: 'object',
        description:
          'The coming nights, tonight first, and what each of them is at each listing the host has but the archived ones',
        required: ['nights', 'listings'],
        properties: {
          nights: { type: 'array', items: { type: 'string' } },
          listings: {
            type: 'array',
            description: 'By listing id',
            items: {
              type: 'object',
              required: ['listingId', 'title', 'nights'],
              properties: {
                listingId: { type: 'string' },
                title: { type: 'string' },
                nights: {
                  type: 'array',
                  description:
                    'In the order of `nights`: booked (confirmed and paid), waiting (a request or a booking not paid yet), elsewhere (a stay taken elsewhere), blocked (nobody may book it), free',
                  items: { type: 'string', enum: ['booked', 'waiting', 'elsewhere', 'blocked', 'free'] },
                },
              },
            },
          },
        },
      },
    },
  },
  401: RefusedSchema,
  403: { ...RefusedSchema, description: 'The account is not a host' },
} as const;

export const GetHostOccupancyResSchema = {
  200: {
    type: 'array',
    description: 'One listing per entry, in listing id order, whatever its state',
    items: {
      type: 'object',
      required: ['listingId', 'availableNights', 'bookedNights', 'elsewhereNights', 'occupancy'],
      properties: {
        listingId: { type: 'string' },
        availableNights: { type: 'integer', description: 'The nights not blocked by the host' },
        bookedNights: { type: 'integer', description: 'Among them, the nights booked here' },
        elsewhereNights: { type: 'integer', description: 'Among them, the nights taken elsewhere and not here' },
        occupancy: {
          type: 'integer',
          description:
            'A whole percentage of availableNights, the nights booked here and elsewhere, rounded down; 0 when there are none',
        },
      },
    },
  },
  ...RefusedRangeSchema,
} as const;

/** The shape only: the listings are a list of ids, and a night range is text; the domain refuses what makes no sense. */
export const BlockNightsInListingsBodySchema = {
  type: 'object',
  required: ['listingIds', 'from', 'to'],
  properties: {
    listingIds: { type: 'array', items: { type: 'string' } },
    from: { type: 'string' },
    to: { type: 'string' },
  },
} as const;

/** A year, written YYYY. Shape only; the domain refuses a year that is not one, as a 400 that names the rule. */
export const BookingSourcesQuerySchema = {
  type: 'object',
  required: ['year'],
  properties: {
    year: { type: 'string', description: 'The year, written YYYY, whose stays are counted by the month they check in' },
  },
} as const;

export const GetBookingSourcesResSchema = {
  200: {
    type: 'array',
    description:
      'One entry per month and source with any confirmed stay checking in, by month, then hostPage, widget, search, link, assistant',
    items: {
      type: 'object',
      required: ['month', 'source', 'bookings', 'nights'],
      properties: {
        month: { type: 'string', description: 'YYYY-MM' },
        source: { type: 'string', enum: ['hostPage', 'widget', 'search', 'link', 'assistant'] },
        bookings: { type: 'integer' },
        nights: { type: 'integer' },
      },
    },
  },
  400: { ...RefusedSchema, description: 'A year that is not one; the message names the rule it broke' },
  401: RefusedSchema,
  403: { ...RefusedSchema, description: 'The account is not a host' },
} as const;
