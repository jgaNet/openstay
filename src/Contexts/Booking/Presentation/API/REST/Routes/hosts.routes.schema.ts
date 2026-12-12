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

export const ListHostBookingsResSchema = {
  200: {
    type: 'array',
    description:
      'Requested and confirmed bookings, and the stays taken elsewhere, each marked by `elsewhere`, by check-in date, then listing id, then id',
    items: {
      anyOf: [
        {
          ...BookingSchema,
          required: [...BookingSchema.required, 'elsewhere'],
          properties: {
            ...BookingSchema.properties,
            elsewhere: { type: 'boolean', enum: [false], description: 'A booking made on OpenStay' },
          },
        },
        {
          ...OutsideStaySchema,
          required: [...OutsideStaySchema.required, 'elsewhere'],
          properties: {
            ...OutsideStaySchema.properties,
            elsewhere: {
              type: 'boolean',
              enum: [true],
              description: 'A stay taken elsewhere (the outside-stays storm)',
            },
          },
        },
      ],
    },
  },
  ...RefusedRangeSchema,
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
