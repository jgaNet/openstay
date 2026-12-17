/**
 * The Experiences API's schemas (the experience-catalog storm). A command's body is checked for its shape only: a field missing or of
 * the wrong type answers 400; whether a value is allowed (a length, a language, a category, a range, a country, a time zone, a mode,
 * an address) is the domain's to refuse, as the operation's ERROR behind the 202, named by the rule (API-BODY-SHAPE). A query string
 * is text, and which searches make sense is the domain's to refuse, by name.
 */

/** An experience's id, in the path. */
export const ExperienceParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

/** Drafts an experience: for the caller, or for an organisation it owns or manages. The body may be left out. */
export const DraftExperienceBodySchema = {
  type: ['object', 'null'],
  properties: { organisationId: { type: 'string' } },
} as const;

/** Describes an experience: its default language, its title, its description and its categories. */
export const DescribeExperienceBodySchema = {
  type: 'object',
  required: ['defaultLanguage', 'title', 'description', 'categories'],
  properties: {
    defaultLanguage: { type: 'string', description: 'A language tag such as fr, en or en-GB.' },
    title: { type: 'string' },
    description: { type: 'string' },
    categories: {
      type: 'array',
      items: { type: 'string' },
      description:
        'One to three of nature, culture, heritage, gastronomy, sport, relaxation, family, nightlife, workshops, shows-and-concerts.',
    },
  },
} as const;

/** Places an experience: its point in degrees, its address, its city, its country and the time zone of its place. */
export const LocateExperienceBodySchema = {
  type: 'object',
  required: ['latitude', 'longitude', 'address', 'city', 'country', 'timeZone'],
  properties: {
    latitude: { type: 'number' },
    longitude: { type: 'number' },
    address: { type: 'string' },
    city: { type: 'string' },
    country: { type: 'string' },
    timeZone: { type: 'string', description: 'A name of the tz database, such as Europe/Paris.' },
  },
} as const;

/** Sets how a person attends an experience: free, or external with the https address where it is booked. */
export const SetExperienceAccessBodySchema = {
  type: 'object',
  required: ['mode'],
  properties: {
    mode: { type: 'string', description: 'free or external.' },
    bookingUrl: { type: ['string', 'null'], description: 'The https address where it is booked, for external.' },
  },
} as const;

/** An occurrence's id, in the path. */
export const OccurrenceParamsSchema = ExperienceParamsSchema;

const RangeSchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: { from: { type: 'string' }, to: { type: 'string' } },
} as const;

/** Sets when an experience is open: for days of the week, ranges of hours, and the dates it is closed. */
export const SetOpeningHoursBodySchema = {
  type: 'object',
  required: ['week'],
  properties: {
    week: {
      type: 'object',
      additionalProperties: { type: 'array', items: RangeSchema },
      description:
        'For days among mon, tue, wed, thu, fri, sat, sun (a day left out is closed): ranges HH:MM to HH:MM in the time zone of the place, at most six, not overlapping, ending by 24:00. An empty week with no closed dates clears the opening hours.',
    },
    closedDates: {
      type: 'array',
      items: { type: 'string' },
      description: 'The days it is closed all the same, YYYY-MM-DD, at most 366.',
    },
  },
} as const;

/** Sets the best times to visit an experience: none clears them. */
export const SetBestTimesBodySchema = {
  type: 'object',
  required: ['times'],
  properties: {
    times: {
      type: 'array',
      items: {
        type: 'object',
        required: ['from', 'to', 'crowd'],
        properties: {
          months: {
            type: ['array', 'null'],
            items: { type: 'number' },
            description: 'The months it holds for, 1 to 12; left out or null for the whole year.',
          },
          from: { type: 'string', description: 'HH:MM' },
          to: { type: 'string', description: 'HH:MM, up to 24:00' },
          crowd: { type: 'string', description: 'quiet, moderate or busy.' },
        },
      },
    },
  },
} as const;

/** Schedules occurrences of an experience: one, or one every week until a day. */
export const ScheduleOccurrencesBodySchema = {
  type: 'object',
  required: ['start', 'end'],
  properties: {
    start: { type: 'string', description: 'YYYY-MM-DDTHH:MM, on a clock of the place.' },
    end: { type: 'string', description: 'YYYY-MM-DDTHH:MM, on a clock of the place.' },
    capacity: { type: ['number', 'null'], description: 'A whole number from 1 to 100000, or none.' },
    repeatWeeklyUntil: {
      type: ['string', 'null'],
      description:
        'YYYY-MM-DD: one occurrence every week until this day, inclusive; at most 27, six months ahead at most.',
    },
  },
} as const;

export const AcceptedResSchema = {
  202: { type: 'object', required: ['operationId'], properties: { operationId: { type: 'string' } } },
} as const;

/** The search's query string: a point (lat, lng), a radius in kilometres, a category, a cursor and a limit, each text. */
export const SearchExperiencesQuerySchema = {
  type: 'object',
  properties: {
    lat: { type: 'string' },
    lng: { type: 'string' },
    radiusKm: { type: 'string' },
    category: { type: 'string' },
    from: { type: 'string', description: 'YYYY-MM-DD: the first day searched, a local day of each place.' },
    to: { type: 'string', description: 'YYYY-MM-DD: the last day searched, at most 31 days after from.' },
    cursor: { type: 'string' },
    limit: { type: 'string' },
  },
} as const;

const ErrorSchema = {
  type: 'object',
  required: ['error'],
  properties: { error: { type: 'string' }, message: { type: 'string' } },
} as const;

const OpeningHoursSchema = {
  type: ['object', 'null'],
  required: ['week', 'closedDates'],
  properties: {
    week: {
      type: 'object',
      required: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
      properties: Object.fromEntries(
        ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map(day => [day, { type: 'array', items: RangeSchema }]),
      ),
    },
    closedDates: { type: 'array', items: { type: 'string' } },
  },
} as const;

const BestTimeSchema = {
  type: 'object',
  required: ['months', 'from', 'to', 'crowd'],
  properties: {
    months: { type: ['array', 'null'], items: { type: 'number' } },
    from: { type: 'string' },
    to: { type: 'string' },
    crowd: { type: 'string' },
  },
} as const;

const OccurrenceSchema = {
  type: 'object',
  required: [
    'id',
    'experienceId',
    'start',
    'end',
    'timeZone',
    'startsAt',
    'endsAt',
    'capacity',
    'status',
    'cancelledAt',
  ],
  properties: {
    id: { type: 'string' },
    experienceId: { type: 'string' },
    start: { type: 'string' },
    end: { type: 'string' },
    timeZone: { type: 'string' },
    startsAt: { type: 'string' },
    endsAt: { type: 'string' },
    capacity: { type: ['number', 'null'] },
    status: { type: 'string' },
    cancelledAt: { type: ['string', 'null'] },
  },
} as const;

const ExperienceSchema = {
  type: 'object',
  required: [
    'id',
    'accountId',
    'organisationId',
    'status',
    'defaultLanguage',
    'title',
    'description',
    'categories',
    'location',
    'access',
    'openingHours',
    'bestTimes',
    'draftedAt',
    'publishedAt',
  ],
  properties: {
    id: { type: 'string' },
    accountId: { type: 'string' },
    organisationId: { type: ['string', 'null'] },
    status: { type: 'string' },
    defaultLanguage: { type: ['string', 'null'] },
    title: { type: ['string', 'null'] },
    description: { type: ['string', 'null'] },
    categories: { type: 'array', items: { type: 'string' } },
    location: {
      type: ['object', 'null'],
      required: ['latitude', 'longitude', 'address', 'city', 'country', 'timeZone'],
      properties: {
        latitude: { type: 'number' },
        longitude: { type: 'number' },
        address: { type: 'string' },
        city: { type: 'string' },
        country: { type: 'string' },
        timeZone: { type: 'string' },
      },
    },
    access: {
      type: ['object', 'null'],
      required: ['mode', 'bookingUrl'],
      properties: { mode: { type: 'string' }, bookingUrl: { type: ['string', 'null'] } },
    },
    openingHours: OpeningHoursSchema,
    bestTimes: { type: 'array', items: BestTimeSchema },
    draftedAt: { type: 'string' },
    publishedAt: { type: ['string', 'null'] },
  },
} as const;

/** An experience's page: the experience, and its next scheduled occurrences not over yet, at most five. */
const ExperiencePageSchema = {
  ...ExperienceSchema,
  required: [...ExperienceSchema.required, 'nextOccurrences'],
  properties: { ...ExperienceSchema.properties, nextOccurrences: { type: 'array', items: OccurrenceSchema } },
} as const;

export const GetExperienceResSchema = { 200: ExperiencePageSchema, 404: ErrorSchema } as const;

export const GetExperienceOccurrencesResSchema = {
  200: { type: 'array', items: OccurrenceSchema },
  404: ErrorSchema,
} as const;

export const GetMyExperiencesResSchema = {
  200: { type: 'array', items: ExperienceSchema },
  401: ErrorSchema,
} as const;

export const SearchExperiencesResSchema = {
  200: {
    type: 'object',
    required: ['experiences', 'nextCursor'],
    properties: {
      experiences: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'title', 'categories', 'city', 'country', 'accessMode', 'schedule', 'distanceKm'],
          properties: {
            id: { type: 'string' },
            title: { type: 'string' },
            categories: { type: 'array', items: { type: 'string' } },
            city: { type: 'string' },
            country: { type: 'string' },
            accessMode: { type: 'string' },
            schedule: { type: 'string', description: 'occurrences, opening-hours, or none: found on every date.' },
            distanceKm: { type: 'number' },
          },
        },
      },
      nextCursor: { type: ['string', 'null'] },
    },
  },
  400: ErrorSchema,
} as const;
