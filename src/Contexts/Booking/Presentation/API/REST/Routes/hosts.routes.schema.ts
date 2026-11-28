import { BookingSchema } from '@Contexts/Booking/Presentation/API/REST/Routes/bookings.routes.schema';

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
    description: 'Requested and confirmed bookings, by check-in date, then listing id, then booking id',
    items: BookingSchema,
  },
  ...RefusedRangeSchema,
} as const;

export const GetHostOccupancyResSchema = {
  200: {
    type: 'array',
    description: 'One listing per entry, in listing id order, whatever its state',
    items: {
      type: 'object',
      required: ['listingId', 'availableNights', 'bookedNights', 'occupancy'],
      properties: {
        listingId: { type: 'string' },
        availableNights: { type: 'integer' },
        bookedNights: { type: 'integer' },
        occupancy: {
          type: 'integer',
          description: 'A whole percentage of availableNights, rounded down; 0 when there are none',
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
