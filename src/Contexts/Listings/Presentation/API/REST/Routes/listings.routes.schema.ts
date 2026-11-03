// The shapes only: which values are allowed (a title's length, a capacity's range, a policy's name) is the
// domain's to refuse, behind the 202, as the operation's ERROR (API-BODY-SHAPE).

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

export const ListingBodySchema = {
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

/** A command is accepted with its operation id; its outcome, and a created listing's id, are read at /operations. */
export const AcceptedResSchema = {
  202: {
    description: 'Accepted: the outcome is read at GET /v1/operations/:operationId',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string', format: 'uuid' } },
  },
  400: RefusedSchema,
} as const;

/** The shortest and the longest stay, as the host gives them: the shape only, the domain says which are allowed. */
export const StayLimitsBodySchema = {
  type: 'object',
  required: ['minNights', 'maxNights'],
  properties: {
    minNights: { type: 'integer' },
    maxNights: { type: 'integer' },
  },
} as const;

/** The tourist tax as the host gives it, in cents per guest and night: the shape only, the domain says which are allowed. */
export const TouristTaxBodySchema = {
  type: 'object',
  required: ['perGuestPerNight'],
  properties: {
    perGuestPerNight: { type: 'number' },
  },
} as const;

/** The booking window as the host gives it, in days: the shape only; the range and the order of the two are the domain's to refuse, behind the 202 (API-BODY-SHAPE, ADR 21). */
export const BookingWindowBodySchema = {
  type: 'object',
  required: ['minNoticeDays', 'maxAdvanceDays'],
  properties: {
    minNoticeDays: { type: 'number' },
    maxAdvanceDays: { type: 'number' },
  },
} as const;

/** The arrival days as the host gives them: two lists of day names. Which names are days, and whether a list is empty, is the domain's to refuse, behind the 202 (API-BODY-SHAPE, ADR 22). */
export const ArrivalDaysBodySchema = {
  type: 'object',
  required: ['checkInDays', 'checkOutDays'],
  properties: {
    checkInDays: { type: 'array', items: { type: 'string' } },
    checkOutDays: { type: 'array', items: { type: 'string' } },
  },
} as const;

/** The discounts as the host gives them, in whole percentages: the shape only; the range is the domain's to refuse, behind the 202 (API-BODY-SHAPE, ADR 20). */
export const DiscountsBodySchema = {
  type: 'object',
  required: ['weeklyPercent', 'monthlyPercent'],
  properties: {
    weeklyPercent: { type: 'number' },
    monthlyPercent: { type: 'number' },
  },
} as const;

/** The place of a listing as the host gives it, in degrees: the shape only; the range is the domain's to refuse, behind the 202 (API-BODY-SHAPE, ADR 18). */
/** The organisation a host moves a listing into: its id, the shape only; whether the caller owns it is the domain's to decide, behind the 202 (API-BODY-SHAPE, ADR 27). */
export const MoveToOrganisationBodySchema = {
  type: 'object',
  required: ['organisationId'],
  properties: { organisationId: { type: 'string' } },
} as const;

export const LocationBodySchema = {
  type: 'object',
  required: ['latitude', 'longitude'],
  properties: {
    latitude: { type: 'number' },
    longitude: { type: 'number' },
  },
} as const;

/** The booking mode as the host gives it: the shape only, the domain says which values are allowed (ADR 8). */
export const BookingModeBodySchema = {
  type: 'object',
  required: ['mode'],
  properties: {
    mode: { type: 'string' },
  },
} as const;

/** The amenities as the host gives them: a list of names. Which names are allowed, and whether one is named twice, is the domain's to refuse (API-BODY-SHAPE). */
export const AmenitiesBodySchema = {
  type: 'object',
  required: ['amenities'],
  properties: {
    amenities: { type: 'array', items: { type: 'string' } },
  },
} as const;

/** The house rules as the host gives them: the shape only; the times and their range are the domain's to refuse (API-BODY-SHAPE). */
export const HouseRulesBodySchema = {
  type: 'object',
  required: ['pets', 'smoking', 'events', 'checkInFrom', 'checkOutBefore'],
  properties: {
    pets: { type: 'boolean' },
    smoking: { type: 'boolean' },
    events: { type: 'boolean' },
    checkInFrom: { type: 'string' },
    checkOutBefore: { type: 'string' },
  },
} as const;

const HouseRulesSchema = {
  type: 'object',
  required: ['pets', 'smoking', 'events', 'checkInFrom', 'checkOutBefore'],
  properties: {
    pets: { type: 'boolean' },
    smoking: { type: 'boolean' },
    events: { type: 'boolean' },
    checkInFrom: { type: 'string' },
    checkOutBefore: { type: 'string' },
  },
} as const;

/** Where a listing is on the map, or null until its host places it (ADR 18). */
const LocationSchema = {
  anyOf: [
    {
      type: 'object',
      required: ['latitude', 'longitude'],
      properties: { latitude: { type: 'number' }, longitude: { type: 'number' } },
    },
    { type: 'null' },
  ],
} as const;

const ListingItemSchema = {
  type: 'object',
  required: [
    'id',
    'hostId',
    'title',
    'city',
    'capacity',
    'nightlyPrice',
    'cleaningFee',
    'cancellationPolicy',
    'minNights',
    'maxNights',
    'touristTax',
    'amenities',
    'houseRules',
    'discounts',
    'bookingWindow',
    'arrivalDays',
    'status',
  ],
  properties: {
    amenities: { type: 'array', items: { type: 'string' } },
    arrivalDays: {
      type: 'object',
      required: ['checkInDays', 'checkOutDays'],
      properties: {
        checkInDays: { type: 'array', items: { type: 'string' } },
        checkOutDays: { type: 'array', items: { type: 'string' } },
      },
    },
    discounts: {
      type: 'object',
      required: ['weeklyPercent', 'monthlyPercent'],
      properties: { weeklyPercent: { type: 'number' }, monthlyPercent: { type: 'number' } },
    },
    bookingWindow: {
      type: 'object',
      required: ['minNoticeDays', 'maxAdvanceDays'],
      properties: { minNoticeDays: { type: 'number' }, maxAdvanceDays: { type: 'number' } },
    },
    houseRules: HouseRulesSchema,
    extraGuests: {
      type: ['object', 'null'],
      properties: { fromGuests: { type: 'number' }, perGuestPerNight: { type: 'number' } },
    },
    lastMinute: {
      type: ['object', 'null'],
      properties: { withinDays: { type: 'number' }, percent: { type: 'number' } },
    },
    id: { type: 'string' },
    hostId: { type: 'string' },
    organisationId: { type: ['string', 'null'] },
    title: { type: 'string' },
    city: { type: 'string' },
    capacity: { type: 'number' },
    nightlyPrice: { type: 'number' },
    cleaningFee: { type: 'number' },
    cancellationPolicy: { type: 'string' },
    minNights: { type: 'number' },
    maxNights: { type: 'number' },
    touristTax: { type: 'number' },
    status: { type: 'string' },
    bookingMode: { type: 'string' },
    location: LocationSchema,
  },
} as const;

export const ListingResSchema = {
  200: { description: 'Success', ...ListingItemSchema },
  404: RefusedSchema,
} as const;

/** The favourites of the signed-in traveller, the most recently saved first: a listing's state is shown, even when it is no longer published. */
export const FavouritesResSchema = {
  200: {
    description: 'Success',
    type: 'array',
    items: {
      type: 'object',
      required: ['id', 'title', 'city', 'nightlyPrice', 'status'],
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        city: { type: 'string' },
        nightlyPrice: { type: 'number' },
        status: { type: 'string' },
      },
    },
  },
  401: RefusedSchema,
} as const;

export const MyListingsResSchema = {
  200: { description: 'Success', type: 'array', items: ListingItemSchema },
  401: RefusedSchema,
} as const;

/** A season as the host gives it: the shape only; the range, the dates and the price are the domain's to refuse, behind the 202 (API-BODY-SHAPE, ADR 19). */
export const SeasonalPriceBodySchema = {
  type: 'object',
  required: ['from', 'to', 'nightlyPrice'],
  properties: {
    from: { type: 'string' },
    to: { type: 'string' },
    nightlyPrice: { type: 'number' },
  },
} as const;

/** Seasons for several listings: the shape only; which listings, which nights and which price are the domain's to refuse. */
export const SeasonalPricesInListingsBodySchema = {
  type: 'object',
  required: ['listingIds', 'from', 'to', 'nightlyPrice'],
  properties: {
    listingIds: { type: 'array', items: { type: 'string' } },
    from: { type: 'string' },
    to: { type: 'string' },
    nightlyPrice: { type: 'number' },
  },
} as const;

/** The range a host clears, or a traveller asks the prices of: the shape only. */
export const SeasonRangeBodySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: {
    from: { type: 'string' },
    to: { type: 'string' },
  },
} as const;

export const PricesQuerySchema = SeasonRangeBodySchema;

/** The price of each night of a range, in date order (ADR 19). */
export const PricesResSchema = {
  200: {
    description: 'Success',
    type: 'array',
    items: {
      type: 'object',
      required: ['date', 'nightlyPrice'],
      properties: { date: { type: 'string' }, nightlyPrice: { type: 'number' } },
    },
  },
  400: RefusedSchema,
  404: RefusedSchema,
} as const;
