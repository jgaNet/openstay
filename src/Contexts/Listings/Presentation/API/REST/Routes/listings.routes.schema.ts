/**
 * The bodies are checked for their shape only: a field missing or of the wrong type is a 400. Which values
 * are allowed (a title's length, a capacity's range, a price's floor, the policy's name) is the domain's to
 * refuse, as the operation's error.
 */
const DescriptionProperties = {
  title: { type: 'string' },
  city: { type: 'string' },
  capacity: { type: 'number' },
  nightlyPrice: { type: 'number' },
  cleaningFee: { type: 'number' },
  cancellationPolicy: { type: 'string' },
} as const;

const DescriptionFields = ['title', 'city', 'capacity', 'nightlyPrice', 'cleaningFee', 'cancellationPolicy'];

export const DraftListingBodySchema = {
  type: 'object',
  required: DescriptionFields,
  properties: DescriptionProperties,
} as const;

export const DescribeListingBodySchema = DraftListingBodySchema;

/** The shape only: the organisation is an id, which is the domain's to refuse when the caller does not own it. */
export const MoveListingToOrganisationBodySchema = {
  type: 'object',
  required: ['organisationId'],
  properties: { organisationId: { type: 'string' } },
} as const;

/** The shape only: the values (1 to 365, the shortest not above the longest) are the domain's to refuse. */
export const SetStayLimitsBodySchema = {
  type: 'object',
  required: ['minNights', 'maxNights'],
  properties: { minNights: { type: 'number' }, maxNights: { type: 'number' } },
} as const;

/** The shape only: a day is text, and the range and the price are the domain's to refuse, as the operation's error. */
const NightRangeProperties = {
  from: { type: 'string' },
  to: { type: 'string' },
} as const;

export const SetSeasonalPriceBodySchema = {
  type: 'object',
  required: ['from', 'to', 'nightlyPrice'],
  properties: { ...NightRangeProperties, nightlyPrice: { type: 'number' } },
} as const;

/** The shape only: the listings are a list of ids, the season is as for one listing; the domain refuses what makes no sense. */
export const SetSeasonalPricesBodySchema = {
  type: 'object',
  required: ['listingIds', 'from', 'to', 'nightlyPrice'],
  properties: {
    listingIds: { type: 'array', items: { type: 'string' } },
    ...NightRangeProperties,
    nightlyPrice: { type: 'number' },
  },
} as const;

export const ClearSeasonalPricesBodySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: NightRangeProperties,
} as const;

/** The shape only: a day is text; a range the domain refuses is a 400 that names the rule, for a read. */
export const GetNightlyPricesQuerySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: NightRangeProperties,
} as const;

/** The shape only: each discount is a whole percentage, which is the domain's to refuse when it is out of 0 to 50. */
export const SetDiscountsBodySchema = {
  type: 'object',
  required: ['weeklyPercent', 'monthlyPercent'],
  properties: { weeklyPercent: { type: 'number' }, monthlyPercent: { type: 'number' } },
} as const;

/** The shape only: the latitude and the longitude are numbers of degrees, which is the domain's to refuse when out of range. */
export const LocateListingBodySchema = {
  type: 'object',
  required: ['latitude', 'longitude'],
  properties: { latitude: { type: 'number' }, longitude: { type: 'number' } },
} as const;

/** The shape only: the amount is a whole number of cents, 0 or more, which is the domain's to refuse. */
export const DeclareTouristTaxBodySchema = {
  type: 'object',
  required: ['perGuestPerNight'],
  properties: { perGuestPerNight: { type: 'number' } },
} as const;

/** The shape only: a mode is `instant` or `request`, which is the domain's to refuse. */
export const SetBookingModeBodySchema = {
  type: 'object',
  required: ['mode'],
  properties: { mode: { type: 'string' } },
} as const;

/** The shape only: each amenity is a name from the list, which is the domain's to refuse. */
export const DeclareAmenitiesBodySchema = {
  type: 'object',
  required: ['amenities'],
  properties: { amenities: { type: 'array', items: { type: 'string' } } },
} as const;

/** The shape only: the flags are yes or no, and the times are HH:MM, which is the domain's to refuse. */
export const DeclareHouseRulesBodySchema = {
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

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

const AcceptedSchema = {
  type: 'object',
  required: ['operationId'],
  properties: { operationId: { type: 'string' } },
} as const;

/** The house rules a listing shows: what is allowed, and the times of arrival and departure. */
export const HouseRulesSchema = {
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

/** Where the listing is on the map, in degrees: `null` until its host places it. */
const LocationSchema = {
  type: ['object', 'null'],
  required: ['latitude', 'longitude'],
  properties: { latitude: { type: 'number' }, longitude: { type: 'number' } },
} as const;

/** The shape only: both are whole numbers of days, which is the domain's to refuse when out of its range. */
export const SetBookingWindowBodySchema = {
  type: 'object',
  required: ['minNoticeDays', 'maxAdvanceDays'],
  properties: { minNoticeDays: { type: 'number' }, maxAdvanceDays: { type: 'number' } },
} as const;

/** The window a listing shows: the fewest days of notice and the most days ahead; 0 and 365 until its host sets them. */
const BookingWindowSchema = {
  type: 'object',
  required: ['minNoticeDays', 'maxAdvanceDays'],
  properties: { minNoticeDays: { type: 'number' }, maxAdvanceDays: { type: 'number' } },
} as const;

/** The shape only: both are lists of days, which is the domain's to refuse when a day is not one of the week or a list is empty. */
export const SetArrivalDaysBodySchema = {
  type: 'object',
  required: ['checkInDays', 'checkOutDays'],
  properties: {
    checkInDays: { type: 'array', items: { type: 'string' } },
    checkOutDays: { type: 'array', items: { type: 'string' } },
  },
} as const;

/** The days a listing shows: the weekdays a stay may start on and may end on, each in the order of the week; every day until its host sets them. */
const ArrivalDaysSchema = {
  type: 'object',
  required: ['checkInDays', 'checkOutDays'],
  properties: {
    checkInDays: { type: 'array', items: { type: 'string' } },
    checkOutDays: { type: 'array', items: { type: 'string' } },
  },
} as const;

/** The weekly and the monthly discounts a listing shows, each a whole percentage: 0 until its host sets them. */
const DiscountsSchema = {
  type: 'object',
  required: ['weeklyPercent', 'monthlyPercent'],
  properties: { weeklyPercent: { type: 'number' }, monthlyPercent: { type: 'number' } },
} as const;

const ListingProperties = {
  id: { type: 'string' },
  hostId: { type: 'string' },
  title: { type: 'string' },
  city: { type: 'string' },
  capacity: { type: 'number' },
  nightlyPrice: { type: 'number' },
  cleaningFee: { type: 'number' },
  cancellationPolicy: { type: 'string', enum: ['flexible', 'moderate', 'strict'] },
  status: { type: 'string', enum: ['draft', 'published', 'suspended', 'archived'] },
  minNights: { type: 'number' },
  maxNights: { type: 'number' },
  touristTax: { type: 'number' },
  bookingMode: { type: 'string' },
  amenities: { type: 'array', items: { type: 'string' } },
  houseRules: HouseRulesSchema,
  location: LocationSchema,
  discounts: DiscountsSchema,
  bookingWindow: BookingWindowSchema,
  arrivalDays: ArrivalDaysSchema,
  organisationId: { type: ['string', 'null'] },
} as const;

const ListingSchema = {
  type: 'object',
  required: Object.keys(ListingProperties),
  properties: ListingProperties,
} as const;

export const DraftListingResSchema = {
  202: { ...AcceptedSchema, description: 'Accepted: the new listing id is the operation result' },
  401: RefusedSchema,
} as const;

export const ActionResSchema = {
  202: { ...AcceptedSchema, description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}' },
  401: RefusedSchema,
} as const;

export const GetListingResSchema = {
  200: ListingSchema,
  403: RefusedSchema,
  404: RefusedSchema,
} as const;

/** The price of each night of the range, in date order: a day and the price of that night in cents. */
export const GetNightlyPricesResSchema = {
  200: {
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

export const GetMyListingsResSchema = {
  200: { type: 'array', items: ListingSchema },
  401: RefusedSchema,
  403: RefusedSchema,
} as const;
