// Shapes only (API-BODY-SHAPE): which values are allowed is the domain's to decide.
export const ListingDescriptionBodySchema = {
  type: 'object',
  required: ['title', 'city', 'capacity', 'nightlyPrice', 'cleaningFee', 'cancellationPolicy'],
  properties: {
    title: { type: 'string' },
    city: { type: 'string' },
    capacity: { type: 'number' },
    nightlyPrice: { type: 'number' },
    cleaningFee: { type: 'number' },
    cancellationPolicy: { type: 'string' },
  },
} as const;

export const ListingParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

export const ListingCommandResSchema = {
  202: { type: 'object', properties: { operationId: { type: 'string' } } },
  400: RefusedSchema,
} as const;

const ListingSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    hostId: { type: 'string' },
    title: { type: 'string' },
    city: { type: 'string' },
    capacity: { type: 'number' },
    nightlyPrice: { type: 'number' },
    cleaningFee: { type: 'number' },
    cancellationPolicy: { type: 'string' },
    status: { type: 'string' },
    minNights: { type: 'number' },
    maxNights: { type: 'number' },
    touristTax: { type: 'number' },
    bookingMode: { type: 'string' },
  },
} as const;

export const TouristTaxBodySchema = {
  type: 'object',
  required: ['perGuestPerNight'],
  properties: {
    perGuestPerNight: { type: 'number' },
  },
} as const;

export const StayLimitsBodySchema = {
  type: 'object',
  required: ['minNights', 'maxNights'],
  properties: {
    minNights: { type: 'number' },
    maxNights: { type: 'number' },
  },
} as const;

export const GetListingResSchema = {
  200: ListingSchema,
  404: RefusedSchema,
} as const;

export const GetMyListingsResSchema = {
  200: { type: 'array', items: ListingSchema },
  401: RefusedSchema,
} as const;

/** Its shape only: whether the mode is `instant` or `request` is the listing's to say (UnknownBookingMode). */
export const BookingModeBodySchema = {
  type: 'object',
  required: ['mode'],
  properties: {
    mode: { type: 'string' },
  },
} as const;
