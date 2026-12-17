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

/** An experience's id and the language of a translation, in the path. */
export const TranslationParamsSchema = {
  type: 'object',
  required: ['id', 'lang'],
  properties: { id: { type: 'string' }, lang: { type: 'string', description: 'A language tag such as en or de-CH.' } },
} as const;

/** Translates an experience: its title and description in the language of the path. */
export const TranslateExperienceBodySchema = {
  type: 'object',
  required: ['title', 'description'],
  properties: {
    title: { type: 'string' },
    description: { type: 'string' },
  },
} as const;

/** Sets an experience's indicative price: free, or per adult and optionally per child, in the minor unit of a currency. */
export const PriceExperienceBodySchema = {
  type: 'object',
  required: ['free'],
  properties: {
    free: { type: 'boolean' },
    perAdult: { type: ['number', 'null'], description: 'For a priced one: a whole number above 0, in the minor unit.' },
    perChild: { type: ['number', 'null'], description: 'A whole number from 0, in the minor unit, or none.' },
    currency: { type: ['string', 'null'], description: 'CHF, EUR, GBP or JPY.' },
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

/** A photo's id, beside its experience's, in the path. */
export const ExperiencePhotoParamsSchema = {
  type: 'object',
  required: ['id', 'photo'],
  properties: { id: { type: 'string' }, photo: { type: 'string' } },
} as const;

/** The shape only: the name is text. Its length, and the file's type and size, are the experience's to refuse (API-BODY-SHAPE). */
export const AddExperiencePhotoQuerySchema = {
  type: 'object',
  required: ['name'],
  properties: { name: { type: 'string' } },
} as const;

/** The shape only: the address is text. Whether Akoste may fetch it, and what it holds, are the fetcher's and the experience's to refuse. */
export const AddExperiencePhotoFromUrlBodySchema = {
  type: 'object',
  required: ['url'],
  properties: { url: { type: 'string' } },
} as const;

/**
 * The shape only (API-BODY-SHAPE): a list of files, each with its provider, its id for the file and the address it is read from. How
 * many files, and whether each is a photo, is the experience's to decide (`InvalidPhotoImport`, then each file's own answer).
 */
export const ImportExperiencePhotosBodySchema = {
  type: 'object',
  required: ['photos'],
  properties: {
    photos: {
      type: 'array',
      items: {
        type: 'object',
        required: ['provider', 'fileId', 'url'],
        properties: {
          provider: { type: 'string' },
          fileId: { type: 'string' },
          url: { type: 'string', description: 'A temporary https address the file is read from; it is never kept.' },
          name: { type: 'string' },
        },
      },
    },
  },
} as const;

/** The shape only: a list of ids. Whether it is the experience's photos, each once, is the experience's to refuse (`InvalidPhotoOrder`). */
export const ReorderExperiencePhotosBodySchema = {
  type: 'object',
  required: ['photoIds'],
  properties: { photoIds: { type: 'array', items: { type: 'string' } } },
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
    free: { type: 'string', description: 'true: the free experiences only.' },
    maxPrice: {
      type: 'string',
      description:
        'The most per adult, in the minor unit of currency: the free experiences and those priced in that currency at most this. Other currencies are not converted.',
    },
    currency: { type: 'string', description: 'The currency of maxPrice: CHF, EUR, GBP or JPY.' },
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

/** An indicative price as it is read: free, or per adult and per child in the minor unit of its currency; always indicative. */
const PriceSchema = {
  type: ['object', 'null'],
  required: ['free', 'indicative'],
  properties: {
    free: { type: 'boolean' },
    perAdult: { type: 'integer' },
    perChild: { type: ['integer', 'null'] },
    currency: { type: 'string' },
    indicative: { type: 'boolean' },
  },
  description: 'Null until it is priced. Paid at the organiser’s, never on Akoste.',
} as const;

/** A photo as it is read: its id, its stable public address, its type, its size in bytes, and when it was added, ISO 8601. */
const PhotoSchema = {
  type: 'object',
  required: ['id', 'url', 'type', 'size', 'addedAt'],
  properties: {
    id: { type: 'string' },
    url: { type: 'string' },
    type: { type: 'string' },
    size: { type: 'integer' },
    addedAt: { type: 'string' },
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
    'language',
    'title',
    'description',
    'translations',
    'categories',
    'location',
    'access',
    'openingHours',
    'bestTimes',
    'photos',
    'price',
    'draftedAt',
    'publishedAt',
    'unpublishedAt',
    'archivedAt',
    'suspendedAt',
  ],
  properties: {
    id: { type: 'string' },
    accountId: { type: 'string' },
    organisationId: { type: ['string', 'null'] },
    status: { type: 'string' },
    defaultLanguage: { type: ['string', 'null'] },
    language: {
      type: ['string', 'null'],
      description: 'The language title and description are in: the best match for Accept-Language, else the default.',
    },
    title: { type: ['string', 'null'] },
    description: { type: ['string', 'null'] },
    translations: { type: 'array', items: { type: 'string' }, description: 'The languages it is translated into.' },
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
    photos: { type: 'array', items: PhotoSchema, description: "In its organiser's order, the first the cover." },
    price: PriceSchema,
    draftedAt: { type: 'string' },
    publishedAt: { type: ['string', 'null'] },
    unpublishedAt: { type: ['string', 'null'] },
    archivedAt: { type: ['string', 'null'] },
    suspendedAt: { type: ['string', 'null'] },
  },
} as const;

/** An experience's page: the experience, its next scheduled occurrences not over yet, at most five, and its digest. */
const ExperiencePageSchema = {
  ...ExperienceSchema,
  required: [...ExperienceSchema.required, 'nextOccurrences', 'digest'],
  properties: {
    ...ExperienceSchema.properties,
    nextOccurrences: { type: 'array', items: OccurrenceSchema },
    digest: {
      type: 'string',
      description: 'What an approval to publish, archive or reinstate it binds to: the experience as it is now.',
    },
  },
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
          required: [
            'id',
            'title',
            'language',
            'categories',
            'city',
            'country',
            'accessMode',
            'price',
            'schedule',
            'cover',
            'distanceKm',
          ],
          properties: {
            id: { type: 'string' },
            title: { type: 'string' },
            language: { type: 'string' },
            categories: { type: 'array', items: { type: 'string' } },
            city: { type: 'string' },
            country: { type: 'string' },
            accessMode: { type: 'string' },
            price: PriceSchema,
            schedule: { type: 'string', description: 'occurrences, opening-hours, or none: found on every date.' },
            cover: { ...PhotoSchema, type: ['object', 'null'], description: 'The first of its photos, or null.' },
            distanceKm: { type: 'number' },
          },
        },
      },
      nextCursor: { type: ['string', 'null'] },
    },
  },
  400: ErrorSchema,
} as const;

export const GetExperienceChecklistResSchema = {
  200: {
    type: 'object',
    required: ['experienceId', 'status', 'progress', 'steps', 'publishBlockers'],
    properties: {
      experienceId: { type: 'string' },
      status: { type: 'string' },
      progress: {
        type: 'object',
        required: ['done', 'total'],
        properties: { done: { type: 'integer' }, total: { type: 'integer' } },
      },
      steps: {
        type: 'array',
        description: 'description, location, access, price (required); photos, schedule, translations (recommended).',
        items: {
          type: 'object',
          required: ['key', 'done', 'required'],
          properties: { key: { type: 'string' }, done: { type: 'boolean' }, required: { type: 'boolean' } },
        },
      },
      publishBlockers: {
        type: 'array',
        description: 'What publishing refuses now, in the order it refuses it.',
        items: {
          type: 'object',
          required: ['code', 'message'],
          properties: { code: { type: 'string' }, message: { type: 'string' } },
        },
      },
    },
  },
  401: ErrorSchema,
  404: ErrorSchema,
} as const;

/** The shape only: a note is text. Its length, 1 to 500 characters, is the experience's to refuse (API-BODY-SHAPE). */
export const ReinstateExperienceBodySchema = {
  type: 'object',
  required: ['note'],
  properties: { note: { type: 'string' } },
} as const;

/**
 * What the operations answer as their result, once they ran (`GET /operations/{id}`), and what an assistant's tool answers: the
 * reinstatement's id and status, a cancelled occurrence's id, the occurrences scheduled, a photo added, the photos left after a
 * reorder or a removal, and an import, each file answered on its own.
 */
export const ReinstateExperienceResultSchema = {
  type: 'object',
  required: ['id', 'status'],
  properties: { id: { type: 'string' }, status: { type: 'string' } },
} as const;

export const CancelOccurrenceResultSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string', description: 'The occurrence cancelled.' } },
} as const;

export const ScheduleOccurrencesResultSchema = {
  type: 'object',
  required: ['ids'],
  properties: {
    ids: {
      type: 'array',
      items: { type: 'string' },
      description: 'The occurrences scheduled, the first to start first.',
    },
  },
} as const;

export const ExperiencePhotoResultSchema = PhotoSchema;

export const ExperiencePhotosResultSchema = {
  type: 'object',
  required: ['photos'],
  properties: { photos: { type: 'array', items: PhotoSchema, description: 'In order, the first the cover.' } },
} as const;

export const ImportExperiencePhotosResultSchema = {
  type: 'object',
  required: ['experienceId', 'results', 'summary', 'photos'],
  properties: {
    experienceId: { type: 'string' },
    results: {
      type: 'array',
      items: {
        type: 'object',
        required: ['fileId', 'status'],
        properties: {
          fileId: { type: 'string' },
          status: { type: 'string', enum: ['uploaded', 'alreadyImported', 'rejected'] },
          photoId: { type: 'string' },
          url: { type: 'string' },
          error: {
            type: 'object',
            required: ['code', 'message', 'action'],
            properties: {
              code: { type: 'string' },
              message: { type: 'string' },
              action: { type: 'string', enum: ['retry', 'send_again', 'choose_another_file', 'remove_photos'] },
            },
          },
        },
      },
    },
    summary: {
      type: 'object',
      required: ['requested', 'uploaded', 'alreadyImported', 'rejected', 'totalPhotos', 'remainingSlots'],
      properties: {
        requested: { type: 'integer' },
        uploaded: { type: 'integer' },
        alreadyImported: { type: 'integer' },
        rejected: { type: 'integer' },
        totalPhotos: { type: 'integer' },
        remainingSlots: { type: 'integer' },
      },
    },
    photos: { type: 'array', items: PhotoSchema },
  },
} as const;
