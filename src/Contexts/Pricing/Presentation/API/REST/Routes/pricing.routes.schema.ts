/**
 * The bodies are checked for their shape only: a field missing or of the wrong type is a 400. Which values are allowed (a
 * range of nights, a price's floor, a discount's range, the guests a listing includes and its fee) is the domain's to refuse,
 * as the operation's error.
 */
const NightRangeProperties = {
  from: { type: 'string' },
  to: { type: 'string' },
} as const;

export const SetSeasonalPriceBodySchema = {
  type: 'object',
  required: ['from', 'to', 'nightlyPrice'],
  properties: { ...NightRangeProperties, nightlyPrice: { type: 'number' } },
} as const;

/** The shape only: a list of nights, each a day and a price; how many, which days and which prices are allowed is the domain's to refuse. */
export const SetNightlyPricesBodySchema = {
  type: 'object',
  required: ['prices'],
  properties: {
    prices: {
      type: 'array',
      items: {
        type: 'object',
        required: ['date', 'nightlyPrice'],
        properties: { date: { type: 'string' }, nightlyPrice: { type: 'number' } },
      },
    },
  },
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

/** The shape only: the guests and the fee are numbers, which is the domain's to refuse when out of its range. */
export const SetExtraGuestFeeBodySchema = {
  type: 'object',
  required: ['fromGuests', 'perGuestPerNight'],
  properties: { fromGuests: { type: 'number' }, perGuestPerNight: { type: 'number' } },
} as const;

/** The shape only: the days and the percentage are numbers, which is the domain's to refuse when out of their ranges. */
export const SetLastMinuteDiscountBodySchema = {
  type: 'object',
  required: ['withinDays', 'percent'],
  properties: { withinDays: { type: 'number' }, percent: { type: 'number' } },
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

/** The shape only: the code is text, the percentage and the uses are numbers; a name, a percentage or a number of uses the domain does not hold is its error (ADR 47). */
export const CreatePromotionCodeBodySchema = {
  type: 'object',
  required: ['code', 'percent', 'uses'],
  properties: { code: { type: 'string' }, percent: { type: 'number' }, uses: { type: 'number' } },
} as const;

/** The codes of a listing, in the order they were created, each with the uses it has left. */
export const GetPromotionCodesResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['id', 'code', 'percent', 'uses', 'usesLeft'],
      properties: {
        id: { type: 'string' },
        code: { type: 'string', description: 'In capitals' },
        percent: { type: 'number' },
        uses: { type: 'number' },
        usesLeft: { type: 'number' },
      },
    },
  },
  401: RefusedSchema,
  404: RefusedSchema,
} as const;
