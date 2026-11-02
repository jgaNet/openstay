// The shapes of the bodies, by type and by required fields only: whether a value is allowed (a title's
// length, a capacity, a policy, a stay limit) is the domain's to refuse, with its own name, not the schema's.

const DescriptionProperties = {
  title: { type: 'string' },
  city: { type: 'string' },
  capacity: { type: 'number' },
  nightlyPrice: { type: 'number' },
  cleaningFee: { type: 'number' },
  cancellationPolicy: { type: 'string' },
};

const DescriptionRequired = ['title', 'city', 'capacity', 'nightlyPrice', 'cleaningFee', 'cancellationPolicy'];

const StayLimitProperties = {
  minNights: { type: 'number' },
  maxNights: { type: 'number' },
};

export const DraftBodySchema = {
  type: 'object',
  required: DescriptionRequired,
  properties: DescriptionProperties,
};

export const DescribeBodySchema = {
  type: 'object',
  required: DescriptionRequired,
  properties: DescriptionProperties,
};

export const StayLimitsBodySchema = {
  type: 'object',
  required: ['minNights', 'maxNights'],
  properties: StayLimitProperties,
};

export const LocationBodySchema = {
  type: 'object',
  required: ['latitude', 'longitude'],
  properties: { latitude: { type: 'number' }, longitude: { type: 'number' } },
};

export const BookingModeBodySchema = {
  type: 'object',
  required: ['mode'],
  properties: { mode: { type: 'string' } },
};

// Discounts: each a whole percentage of the nights. Whether a percentage is from 0 to 50 is the domain's to say.
export const DiscountsBodySchema = {
  type: 'object',
  required: ['weeklyPercent', 'monthlyPercent'],
  properties: { weeklyPercent: { type: 'number' }, monthlyPercent: { type: 'number' } },
};

// The booking window: each a whole number of days. Whether the notice and the advance are in range, and whether the
// notice is not longer than the advance, is the domain's to say.
export const BookingWindowBodySchema = {
  type: 'object',
  required: ['minNoticeDays', 'maxAdvanceDays'],
  properties: { minNoticeDays: { type: 'number' }, maxAdvanceDays: { type: 'number' } },
};

// The arrival days: each a list of weekdays. Which days are allowed, and that the list is not empty, is the domain's to
// say, so the schema carries no value keyword.
export const ArrivalDaysBodySchema = {
  type: 'object',
  required: ['checkInDays', 'checkOutDays'],
  properties: {
    checkInDays: { type: 'array', items: { type: 'string' } },
    checkOutDays: { type: 'array', items: { type: 'string' } },
  },
};

export const TouristTaxBodySchema = {
  type: 'object',
  required: ['perGuestPerNight'],
  properties: { perGuestPerNight: { type: 'number' } },
};

export const AmenitiesBodySchema = {
  type: 'object',
  required: ['amenities'],
  properties: { amenities: { type: 'array', items: { type: 'string' } } },
};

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
};

export const HouseRulesResSchema = {
  type: 'object',
  required: ['pets', 'smoking', 'events', 'checkInFrom', 'checkOutBefore'],
  properties: HouseRulesBodySchema.properties,
};

export const IdResSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
};

export const ListingResSchema = {
  type: 'object',
  required: [
    'id',
    'hostId',
    ...DescriptionRequired,
    'status',
    'minNights',
    'maxNights',
    'touristTax',
    'discounts',
    'bookingWindow',
    'arrivalDays',
    'bookingMode',
    'amenities',
    'houseRules',
    'location',
    'organisationId',
    'extraGuests',
    'lastMinute',
  ],
  properties: {
    id: { type: 'string' },
    hostId: { type: 'string' },
    organisationId: { type: ['string', 'null'] },
    extraGuests: {
      type: ['object', 'null'],
      required: ['fromGuests', 'perGuestPerNight'],
      properties: { fromGuests: { type: 'number' }, perGuestPerNight: { type: 'number' } },
    },
    lastMinute: {
      type: ['object', 'null'],
      required: ['withinDays', 'percent'],
      properties: { withinDays: { type: 'number' }, percent: { type: 'number' } },
    },
    ...DescriptionProperties,
    status: { type: 'string' },
    ...StayLimitProperties,
    touristTax: { type: 'number' },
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
    arrivalDays: {
      type: 'object',
      required: ['checkInDays', 'checkOutDays'],
      properties: {
        checkInDays: { type: 'array', items: { type: 'string' } },
        checkOutDays: { type: 'array', items: { type: 'string' } },
      },
    },
    bookingMode: { type: 'string', enum: ['instant', 'request'] },
    amenities: { type: 'array', items: { type: 'string' } },
    houseRules: HouseRulesResSchema,
    location: {
      type: ['object', 'null'],
      required: ['latitude', 'longitude'],
      properties: { latitude: { type: 'number' }, longitude: { type: 'number' } },
    },
  },
};

// Seasonal prices: a range of nights and, for a season, its nightly price. Whether a day or a price is allowed is the domain's to say.
export const SeasonalPriceBodySchema = {
  type: 'object',
  required: ['from', 'to', 'nightlyPrice'],
  properties: { from: { type: 'string' }, to: { type: 'string' }, nightlyPrice: { type: 'number' } },
};

// The listings a host sets one seasonal price in, at once: by type and required fields only, as SeasonalPriceBodySchema is.
export const BulkSeasonalPriceBodySchema = {
  type: 'object',
  required: ['listingIds', 'from', 'to', 'nightlyPrice'],
  properties: {
    listingIds: { type: 'array', items: { type: 'string' } },
    from: { type: 'string' },
    to: { type: 'string' },
    nightlyPrice: { type: 'number' },
  },
};

export const ClearSeasonalPricesBodySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: { from: { type: 'string' }, to: { type: 'string' } },
};

export const NightlyPricesQuerySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: { from: { type: 'string' }, to: { type: 'string' } },
};

export const NightlyPriceResSchema = {
  type: 'object',
  required: ['date', 'nightlyPrice'],
  properties: { date: { type: 'string' }, nightlyPrice: { type: 'number' } },
};
