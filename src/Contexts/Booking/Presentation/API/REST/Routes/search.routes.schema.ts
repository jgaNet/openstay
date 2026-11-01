// Shapes only (API-BODY-SHAPE): which values a search may ask is the domain's to decide. A query string
// carries text, and the application never coerces it: the controller reads `guests` as the number it says.
export const SearchQuerySchema = {
  type: 'object',
  properties: {
    city: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'string' },
  },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' }, type: { type: 'string' } },
} as const;

const FoundListingSchema = {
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
  },
} as const;

export const SearchListingsResSchema = {
  200: { type: 'array', items: FoundListingSchema },
  400: RefusedSchema,
} as const;
