/**
 * The bodies are checked for their shape only: a field missing or of the wrong type is a 400. Which values
 * are allowed (a title's length, a capacity's range, a price's floor, the policy's name) is the domain's to
 * refuse, as the operation's error.
 */
const DescriptionProperties = {
  title: { type: 'string' },
  city: { type: 'string' },
  capacity: { type: 'number' },
  /** Left out or null for a listing hosted for free (the free-hosting storm); a paid listing is not published without it. */
  nightlyPrice: { type: ['number', 'null'] },
  cleaningFee: { type: 'number' },
  cancellationPolicy: { type: 'string' },
} as const;

const DescriptionFields = ['title', 'city', 'capacity', 'cleaningFee', 'cancellationPolicy'];

/** A listing is drafted with its country and its currency, which may be left out: France and the euro then (ADR 86). Its describe has none: a country is set on its own route. */
/** The shape only: the text and the counts a description may carry beside its fields; their rules are the domain's (API-BODY-SHAPE). */
const DescriptionExtras = {
  description: { type: 'string' },
  bedrooms: { type: 'number' },
  beds: { type: 'number' },
  bathrooms: { type: 'number' },
} as const;

export const DraftListingBodySchema = {
  type: 'object',
  required: DescriptionFields,
  properties: {
    ...DescriptionProperties,
    country: { type: 'string' },
    currency: { type: 'string' },
    defaultLanguage: { type: 'string' },
    ...DescriptionExtras,
  },
} as const;

export const DescribeListingBodySchema = {
  type: 'object',
  required: DescriptionFields,
  properties: { ...DescriptionProperties, ...DescriptionExtras },
} as const;

/** The shape only: the code is text, and whether it is one of the listed countries is the domain's to refuse (API-BODY-SHAPE). */
export const SetListingCountryBodySchema = {
  type: 'object',
  required: ['country'],
  properties: { country: { type: 'string' } },
} as const;

/** The shape only: the name is text, and whether the tz database knows it is the domain's to refuse (API-BODY-SHAPE). */
export const SetListingTimeZoneBodySchema = {
  type: 'object',
  required: ['timeZone'],
  properties: { timeZone: { type: 'string', description: 'A name of the tz database, such as Europe/Paris' } },
} as const;

/** The shape only: the instructions are text; their length, 1 to 2,000 characters, is the domain's to refuse (API-BODY-SHAPE). */
export const SetArrivalInstructionsBodySchema = {
  type: 'object',
  required: ['instructions'],
  properties: {
    instructions: {
      type: 'string',
      description:
        'What a traveller needs to get in: keys, code, whom to call. Private to the host side and the paid stays',
    },
  },
} as const;

/** The shape only: the tips are text; their length, 1 to 4,000 characters, is the domain's to refuse (API-BODY-SHAPE). */
export const SetLocalTipsBodySchema = {
  type: 'object',
  required: ['tips'],
  properties: {
    tips: {
      type: 'string',
      description:
        'The host’s local tips: restaurants, transport, what to see nearby, practical advice. Private to the host side and the paid stays',
    },
  },
} as const;

/** The shape only: the code is text, and whether it is one of the currencies is the domain's to refuse (API-BODY-SHAPE). */
export const SetListingCurrencyBodySchema = {
  type: 'object',
  required: ['currency'],
  properties: { currency: { type: 'string' } },
} as const;

/** The shape only: the title and the description are text; the title's length and the description's are the domain's to refuse (API-BODY-SHAPE). */
export const TranslateListingBodySchema = {
  type: 'object',
  required: ['title', 'description'],
  properties: { title: { type: 'string' }, description: { type: 'string' } },
} as const;

/** The shape only: the language is text; whether it is a tag, and whether the listing has a text in it, is the domain's to refuse. */
export const SetListingDefaultLanguageBodySchema = {
  type: 'object',
  required: ['language'],
  properties: { language: { type: 'string' } },
} as const;

/** The shape only: the organisation is an id, which is the domain's to refuse when the caller does not own it. */
export const MoveListingToOrganisationBodySchema = {
  type: 'object',
  required: ['organisationId'],
  properties: { organisationId: { type: 'string' } },
} as const;

/** The shape only: the values (1 to 365, the shortest not above the longest) are the domain's to refuse. */
/** The shape only: a number is text. Its length and its format are the domain's to refuse, as the operation's error (API-BODY-SHAPE). */
export const SetRegistrationNumberBodySchema = {
  type: 'object',
  required: ['number'],
  properties: { number: { type: 'string' } },
} as const;

export const SetStayLimitsBodySchema = {
  type: 'object',
  required: ['minNights', 'maxNights'],
  properties: { minNights: { type: 'number' }, maxNights: { type: 'number' } },
} as const;

/** The shape only: a day is text, and the range and the price are the domain's to refuse, as the operation's error. */
/**
 * The shape only: an address is text, placed by the geocoder; the latitude and the longitude are numbers of degrees. Which was given,
 * and whether the point is in range, is the domain's to refuse.
 */
export const LocateListingBodySchema = {
  type: 'object',
  properties: {
    address: { type: 'string' },
    latitude: { type: 'number' },
    longitude: { type: 'number' },
    postalCode: {
      type: 'string',
      description: 'The postal code of the address, with the coordinates: a search by region reads it',
    },
  },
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

/** The shape only: whether the listing is hosted for free, and the longest free stay; its length is the domain's to refuse. */
export const SetFreeHostingBodySchema = {
  type: 'object',
  required: ['free'],
  properties: {
    free: { type: 'boolean' },
    maxNights: { type: ['integer', 'null'] },
    cardRequired: {
      type: 'boolean',
      description:
        'Whether the traveller is asked for a card verified at the provider, never charged; false when left out',
    },
  },
} as const;

/** The shape only: how many people, which events and what deposit are the domain's to refuse (the event-venues storm). */
export const SetEventVenueBodySchema = {
  type: 'object',
  required: ['venue'],
  properties: {
    venue: {
      type: 'boolean',
      description: 'Whether the listing is let as an event venue; false makes it a home again',
    },
    attendees: { type: 'integer', description: 'The people it receives, 1 to 10,000' },
    sleeps: { type: 'integer', description: 'The people it sleeps, 0 to 16; 0 when left out' },
    eventTypes: {
      type: 'array',
      items: { type: 'string' },
      description: 'The events it takes, from GET /event-types; one at least',
    },
    deposit: {
      type: 'integer',
      description:
        "The deposit held on the renter's card, in the listing's currency's minor unit, 0 to 3,000 of its major unit",
    },
  },
} as const;

/** The closed list of events a venue may take, in the reader's language (the event-venues storm). */
export const GetEventTypesResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['name', 'label'],
      properties: { name: { type: 'string' }, label: { type: 'string' } },
    },
  },
} as const;

/** The shape only: a visibility is `listed` or `unlisted`, which is the domain's to refuse. */
export const SetListingVisibilityBodySchema = {
  type: 'object',
  required: ['visibility'],
  properties: { visibility: { type: 'string' } },
} as const;

/** The shape only: each amenity is a name from the list, which is the domain's to refuse. */
export const DeclareAmenitiesBodySchema = {
  type: 'object',
  required: ['amenities'],
  properties: { amenities: { type: 'array', items: { type: 'string' } } },
} as const;

/** The shape only: each setting is a name from the closed list (ADR 122), which is the domain's to refuse. */
export const DeclareSettingsBodySchema = {
  type: 'object',
  required: ['settings'],
  properties: { settings: { type: 'array', items: { type: 'string' } } },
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

/** A refusal answered at once, under the name of the rule that refused it. */
const NamedRefusalSchema = {
  type: 'object',
  properties: { error: { type: 'string' }, message: { type: 'string' } },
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
/**
 * A listing's point as its reader is answered it (ADR 115): a home moved from the point its host set by at most `withinMetres` (100),
 * a unit of a room type, and any point read by its host, exactly (`withinMetres` 0).
 */
const LocationSchema = {
  type: ['object', 'null'],
  required: ['latitude', 'longitude', 'withinMetres'],
  properties: {
    latitude: { type: 'number' },
    longitude: { type: 'number' },
    withinMetres: { type: 'integer' },
    postalCode: { type: ['string', 'null'], description: 'The postal code of its address, to its host only' },
  },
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

/** The guests a listing's price includes and the fee for each guest above them: none, null, until its host sets them (ADR 45). */
const ExtraGuestsSchema = {
  type: ['object', 'null'],
  required: ['fromGuests', 'perGuestPerNight'],
  properties: { fromGuests: { type: 'number' }, perGuestPerNight: { type: 'number' } },
} as const;

/** The last-minute discount a listing shows: none, null, until its host sets it (Pricing's, ADR 46). */
const LastMinuteSchema = {
  type: ['object', 'null'],
  required: ['withinDays', 'percent'],
  properties: { withinDays: { type: 'number' }, percent: { type: 'number' } },
} as const;

/**
 * A photo of a listing as a screen reads it (feature listing-photos): its id, the stable public address its bytes are served at, its
 * type (`image/jpeg`, `image/png` or `image/webp`), its size in bytes, and when it was added, ISO 8601.
 */
export const ListingPhotoSchema = {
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

/** The photos of a listing, in the host's order, the first the cover; none until the host adds one. */
export const ListingPhotosSchema = { type: 'array', items: ListingPhotoSchema } as const;

const ListingProperties = {
  id: { type: 'string' },
  hostId: { type: 'string' },
  title: { type: 'string' },
  description: { type: 'string' },
  language: { type: 'string' },
  defaultLanguage: { type: 'string' },
  city: { type: 'string' },
  country: { type: 'string' },
  capacity: { type: 'number' },
  bedrooms: { type: ['number', 'null'] },
  beds: { type: ['number', 'null'] },
  bathrooms: { type: ['number', 'null'] },
  nightlyPrice: {
    type: ['number', 'null'],
    description: 'In cents; null while the listing is hosted for free and asks no price',
  },
  free: {
    type: 'boolean',
    description: 'Whether the host hosts for free: nothing is paid, a stay is on request (the free-hosting storm)',
  },
  freeMaxNights: {
    type: ['integer', 'null'],
    description: 'The longest free stay, in nights; null for a paid listing',
  },
  freeCardRequired: {
    type: 'boolean',
    description:
      'Whether the host of a free listing asks the traveller for a card verified at the provider, never charged',
  },
  eventVenue: {
    type: ['object', 'null'],
    description:
      'What the listing is as an event venue: the people it receives, those it sleeps, the events it takes, the deposit; null for a home',
    required: ['attendees', 'sleeps', 'eventTypes', 'deposit'],
    properties: {
      attendees: { type: 'integer' },
      sleeps: { type: 'integer' },
      eventTypes: { type: 'array', items: { type: 'string' } },
      deposit: { type: 'integer' },
    },
  },
  cleaningFee: { type: 'number' },
  currency: { type: 'string' },
  cancellationPolicy: { type: 'string', enum: ['flexible', 'moderate', 'strict'] },
  status: { type: 'string', enum: ['draft', 'published', 'suspended', 'archived'] },
  suspendedBy: { type: ['string', 'null'], enum: ['host', 'moderation', null] },
  minNights: { type: 'number' },
  maxNights: { type: 'number' },
  touristTax: { type: 'number' },
  bookingMode: { type: 'string' },
  amenities: { type: 'array', items: { type: 'string' } },
  settings: {
    type: 'array',
    items: { type: 'string' },
    description: 'Where it is and what kind of place it is, from the list of settings (ADR 122, ADR 124)',
  },
  proposedSettings: {
    type: 'array',
    description: 'The settings its host proposed that wait for an administrator, searched by no one yet (ADR 124)',
    items: {
      type: 'object',
      required: ['wording', 'family'],
      properties: { wording: { type: 'string' }, family: { type: 'string' } },
    },
  },
  houseRules: HouseRulesSchema,
  houseRulesDeclared: { type: 'boolean' },
  timeZone: {
    type: 'string',
    description:
      'The tz database zone its times are read in: its host’s, else the one where it is placed, else its country’s',
  },
  timeZoneSet: { type: 'boolean' },
  timeZoneFrom: { type: 'string', enum: ['host', 'location', 'country'] },
  arrivalInstructions: {
    type: ['string', 'null'],
    description: 'What a traveller needs to get in: to the host side only, null to anyone else',
  },
  localTips: {
    type: ['string', 'null'],
    description:
      'The host’s local tips (restaurants, transport, what to see nearby): to the host side only, null to anyone else',
  },
  visibility: {
    type: ['string', 'null'],
    enum: ['listed', 'unlisted', null],
    description: 'Whether the search shows it, listed or unlisted: to the host side only, null to anyone else',
  },
  visibilitySet: { type: 'boolean', description: 'Whether its host chose the visibility: to the host side only' },
  location: LocationSchema,
  discounts: DiscountsSchema,
  extraGuests: ExtraGuestsSchema,
  lastMinute: LastMinuteSchema,
  bookingWindow: BookingWindowSchema,
  arrivalDays: ArrivalDaysSchema,
  organisationId: { type: ['string', 'null'] },
  verified: { type: 'boolean' },
  verifiedAt: { type: ['string', 'null'] },
  registrationNumber: { type: ['string', 'null'] },
  photos: ListingPhotosSchema,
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

/** The shape only: a note is text. Its length, 1 to 500 characters, is the listing's to refuse (API-BODY-SHAPE). */
export const ReinstateListingBodySchema = {
  type: 'object',
  required: ['note'],
  properties: {
    note: { type: 'string' },
    approvalId: {
      type: 'string',
      description: 'The administrator’s approval of this decision (ADR 117), from a channel that requires one',
    },
  },
} as const;

/** The reinstated listing, `{ id, status }` once it is published again; a refusal named by its rule otherwise. */
export const ReinstateListingResSchema = {
  200: {
    type: 'object',
    required: ['id', 'status'],
    properties: { id: { type: 'string' }, status: { type: 'string', enum: ['published'] } },
  },
  403: RefusedSchema,
  404: RefusedSchema,
} as const;

/** The shape only: a note is text. Its length, 1 to 500 characters, is the listing's to refuse (API-BODY-SHAPE). */
export const VerifyListingBodySchema = {
  type: 'object',
  required: ['note'],
  properties: {
    note: { type: 'string' },
    approvalId: {
      type: 'string',
      description: 'The administrator’s approval of this decision (ADR 117), from a channel that requires one',
    },
  },
} as const;

/** The verified listing, `{ id, verifiedAt }` once it is verified; a refusal named by its rule otherwise (feature 70). */
export const VerifyListingResSchema = {
  200: {
    type: 'object',
    required: ['id', 'verifiedAt'],
    properties: { id: { type: 'string' }, verifiedAt: { type: 'string' } },
  },
  403: RefusedSchema,
  404: RefusedSchema,
} as const;

/** The shape only: the kind and the name are text. Whether the kind is one of the two, and the name's length, are the listing's to refuse (API-BODY-SHAPE). */
export const SendVerificationDocumentQuerySchema = {
  type: 'object',
  required: ['kind', 'name'],
  properties: { kind: { type: 'string' }, name: { type: 'string' } },
} as const;

/** The shape only: the name is text. Its length, and the file's type and size, are the listing's to refuse (API-BODY-SHAPE). */
export const AddListingPhotoQuerySchema = {
  type: 'object',
  required: ['name'],
  properties: { name: { type: 'string' } },
} as const;

/** What opening an upload link answers (ADR 130): the page the host opens, and when the link expires. */
export const OpenPhotoUploadLinkResultSchema = {
  type: 'object',
  required: ['url', 'expiresAt'],
  properties: {
    url: { type: 'string', description: 'The page where photos are added from the device, without signing in' },
    expiresAt: { type: 'string', description: 'When the link stops taking photos: thirty minutes after it was opened' },
  },
} as const;

export const OpenPhotoUploadLinkResSchema = {
  200: OpenPhotoUploadLinkResultSchema,
  401: NamedRefusalSchema,
  403: NamedRefusalSchema,
  404: NamedRefusalSchema,
  422: NamedRefusalSchema,
} as const;

/** An upload link as its page reads it (ADR 130). */
export const GetPhotoUploadLinkResSchema = {
  200: {
    type: 'object',
    required: ['title', 'status', 'photos', 'maxPhotos', 'expiresAt'],
    properties: {
      title: { type: 'string' },
      status: { type: 'string', enum: ['open', 'closed', 'expired'] },
      photos: { type: 'integer' },
      maxPhotos: { type: 'integer' },
      expiresAt: { type: ['string', 'null'] },
    },
  },
  404: NamedRefusalSchema,
} as const;

/** The shape only: the address is text. Whether Akoste may fetch it, and what it holds, are the fetcher's and the listing's to refuse. */
export const AddListingPhotoFromUrlBodySchema = {
  type: 'object',
  required: ['url'],
  properties: { url: { type: 'string' } },
} as const;

/**
 * The shape only (API-BODY-SHAPE): a list of files, each with its provider, its id for the file and the address it is read from.
 * How many files, and whether each is a photo, is the listing's to decide (`InvalidPhotoImport`, then each file's own answer).
 */
export const ImportListingPhotosBodySchema = {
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
          url: { type: 'string' },
          name: { type: 'string' },
        },
      },
    },
  },
} as const;

const ImportedPhotoSchema = {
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

/** What an import answers (feature import-listing-photos): each file on its own, a summary, the listing's photos in order. */
export const ImportListingPhotosResSchema = {
  type: 'object',
  required: ['listingId', 'listingStatus', 'results', 'summary', 'photos', 'uploadPage'],
  properties: {
    listingId: { type: 'string' },
    listingStatus: { type: 'string' },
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
              action: {
                type: 'string',
                enum: ['retry', 'send_again', 'choose_another_file', 'use_upload_page', 'remove_photos'],
              },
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
    photos: { type: 'array', items: ImportedPhotoSchema },
    uploadPage: { type: 'string' },
  },
} as const;

/** The shape only: a list of ids. Whether it is the listing's photos, each once, is the listing's to refuse (`InvalidPhotoOrder`). */
export const ReorderListingPhotosBodySchema = {
  type: 'object',
  required: ['photoIds'],
  properties: { photoIds: { type: 'array', items: { type: 'string' } } },
} as const;

/** What an add answers as the operation's result, and what a tool answers: the photo as it is kept (feature listing-photos). */
export const AddListingPhotoResultSchema = ListingPhotoSchema;

/** What a reorder and a removal answer as the operation's result, and what a tool answers: the photos left, in order. */
export const ListingPhotosResultSchema = {
  type: 'object',
  required: ['photos'],
  properties: { photos: ListingPhotosSchema },
} as const;

/** The shape only: a reason is text. Its length, 1 to 500 characters, is the listing's to refuse (API-BODY-SHAPE). */
export const RefuseListingVerificationBodySchema = {
  type: 'object',
  required: ['reason'],
  properties: {
    reason: { type: 'string' },
    approvalId: {
      type: 'string',
      description: 'The administrator’s approval of this decision (ADR 117), from a channel that requires one',
    },
  },
} as const;

/** The refused request, `{ id, refusedAt }` once it is refused; a refusal named by its rule otherwise (feature 106). */
export const RefuseListingVerificationResSchema = {
  200: {
    type: 'object',
    required: ['id', 'refusedAt'],
    properties: { id: { type: 'string' }, refusedAt: { type: 'string' } },
  },
  403: RefusedSchema,
  404: RefusedSchema,
} as const;

/** A document sent for a verification, as the host side reads it: what it is, never its bytes (feature 106). */
const VerificationDocumentSchema = {
  type: 'object',
  required: ['id', 'kind', 'name', 'type', 'size', 'sentAt'],
  properties: {
    id: { type: 'string' },
    kind: { type: 'string', enum: ['identity', 'home'] },
    name: { type: 'string' },
    type: { type: 'string', description: 'application/pdf, image/jpeg or image/png, read from the bytes' },
    size: { type: 'integer', description: 'In bytes' },
    sentAt: { type: 'string' },
  },
} as const;

/** Where a listing's verification stands, as its host side reads it (feature 106). */
export const GetListingVerificationResSchema = {
  200: {
    type: 'object',
    required: ['status', 'documents', 'requestedAt', 'refusalReason', 'refusedAt', 'verifiedAt'],
    properties: {
      status: { type: 'string', enum: ['none', 'pending', 'refused', 'verified'] },
      documents: { type: 'array', items: VerificationDocumentSchema },
      requestedAt: { type: ['string', 'null'] },
      refusalReason: { type: ['string', 'null'] },
      refusedAt: { type: ['string', 'null'] },
      verifiedAt: { type: ['string', 'null'] },
    },
  },
  401: RefusedSchema,
  404: RefusedSchema,
} as const;

/**
 * What happened at a listing, newest first, as its reader reads it (ADR 167): who they read it as, and each entry with when (`null`
 * for a time the store never knew), what it is about, the fact by its public name, who made it — named when the reader may know who
 * — the booking it is about, and its details.
 */
export const GetListingHistoryResSchema = {
  200: {
    type: 'object',
    required: ['listingId', 'title', 'readAs', 'entries'],
    properties: {
      listingId: { type: 'string' },
      title: { type: 'string' },
      readAs: { type: 'string', enum: ['administrator', 'host', 'traveller'] },
      entries: {
        type: 'array',
        items: {
          type: 'object',
          required: ['at', 'about', 'fact', 'by', 'bookingId', 'details'],
          properties: {
            at: { type: ['string', 'null'] },
            about: { type: 'string', enum: ['listing', 'booking', 'review', 'claim', 'report'] },
            fact: { type: 'string' },
            by: {
              type: 'object',
              required: ['role', 'id', 'name'],
              properties: {
                role: { type: 'string', enum: ['host', 'traveller', 'administrator', 'akoste', 'account'] },
                id: { type: ['string', 'null'] },
                name: { type: ['string', 'null'] },
              },
            },
            bookingId: { type: ['string', 'null'] },
            details: {
              type: 'object',
              additionalProperties: { type: ['string', 'number', 'boolean', 'null'] },
            },
          },
        },
      },
    },
  },
  401: RefusedSchema,
  403: NamedRefusalSchema,
  404: RefusedSchema,
} as const;

/**
 * A listing as an administrator decides on it, whatever its status (ADR 117): its verification, the digests an approval of a decision
 * on it binds (`null` where there is nothing to decide), and the page where the documents of its request are read.
 */
export const GetListingToModerateResSchema = {
  200: {
    type: 'object',
    required: [
      'listingId',
      'title',
      'hostId',
      'status',
      'verification',
      'verificationDigest',
      'reinstatementDigest',
      'documentsPage',
    ],
    properties: {
      listingId: { type: 'string' },
      title: { type: 'string' },
      hostId: { type: 'string' },
      status: { type: 'string' },
      verification: GetListingVerificationResSchema[200],
      verificationDigest: { type: ['string', 'null'] },
      reinstatementDigest: { type: ['string', 'null'] },
      documentsPage: { type: 'string' },
    },
  },
  401: RefusedSchema,
  403: RefusedSchema,
  404: RefusedSchema,
} as const;

/** The verification requests pending, the oldest first, as an administrator reads the queue (feature 106). */
export const ListVerificationRequestsResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['listingId', 'title', 'hostId', 'requestedAt', 'documents', 'digest', 'documentsPage'],
      properties: {
        listingId: { type: 'string' },
        title: { type: 'string' },
        hostId: { type: 'string' },
        requestedAt: { type: 'string' },
        documents: { type: 'array', items: VerificationDocumentSchema },
        digest: { type: 'string', description: 'What an approval of a decision on the request binds (ADR 117)' },
        documentsPage: {
          type: 'string',
          description: 'The administrators’ page where the documents are read (ADR 117)',
        },
      },
    },
  },
  401: RefusedSchema,
  403: RefusedSchema,
} as const;

export const ActionResSchema = {
  202: { ...AcceptedSchema, description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}' },
  401: RefusedSchema,
} as const;

/** A listing's rating: each criterion's average and the overall, to one decimal, and the count of its published reviews; `null` with none. */
const RatingSchema = {
  type: ['object', 'null'],
  required: ['cleanliness', 'accuracy', 'communication', 'overall', 'count'],
  properties: {
    cleanliness: { type: 'number' },
    accuracy: { type: 'number' },
    communication: { type: 'number' },
    overall: { type: 'number' },
    count: { type: 'integer' },
  },
} as const;

/** A host's trader information as a listing shows it: who the business is; `null` while the host is private (request 78). */
const TraderSchema = {
  type: ['object', 'null'],
  required: ['legalName', 'registrationNumber', 'address', 'mediator'],
  properties: {
    legalName: { type: 'string' },
    registrationNumber: { type: 'string' },
    address: { type: 'string' },
    mediator: {
      type: ['object', 'null'],
      description: 'The consumer mediator the host adheres to (terms, article 6.9); null when it named none',
      required: ['name', 'website'],
      properties: { name: { type: 'string' }, website: { type: 'string' } },
    },
  },
} as const;

/** The tourist tax rule the listing's city has, shown on the listing alone (feature 91, ADR 90): `null` while the city has none. */
const CityTouristTaxSchema = {
  type: ['object', 'null'],
  properties: {
    kind: { type: 'string', enum: ['per-guest-night', 'percent'] },
    amount: { type: 'number' },
    percent: { type: 'number' },
    capPerGuestNight: { type: 'number' },
    childrenUnder: { type: ['number', 'null'] },
  },
} as const;

export const GetListingResSchema = {
  200: {
    type: 'object',
    required: [...Object.keys(ListingProperties), 'rating', 'trader', 'cityTouristTax', 'example', 'digest'],
    properties: {
      ...ListingProperties,
      rating: RatingSchema,
      trader: TraderSchema,
      cityTouristTax: CityTouristTaxSchema,
      example: {
        type: 'boolean',
        description:
          'Whether its host’s account is a demo account: the listing is shown, and quoted, held or booked by nobody',
      },
      digest: {
        type: 'string',
        description:
          'What binds an approval of the listing’s publication to its terms as they are now (ADR 100): a SHA-256',
      },
    },
  },
  403: RefusedSchema,
  404: RefusedSchema,
} as const;

/** The shape only: the wording and the family are the domain's to refuse (ADR 124). */
export const ProposeSettingBodySchema = {
  type: 'object',
  required: ['wording', 'family'],
  properties: { wording: { type: 'string' }, family: { type: 'string' } },
} as const;

const ApprovalIdProperty = {
  type: 'string',
  description: 'The administrator’s approval of this decision (ADR 117), from a channel that requires one',
} as const;

/** The shape only: the name, the family and the labels are the domain's to refuse (ADR 124). */
export const AcceptSettingProposalBodySchema = {
  type: 'object',
  required: ['name', 'family', 'labels'],
  properties: {
    name: { type: 'string', description: 'The name it is searched by: lower case words joined by hyphens' },
    family: { type: 'string' },
    labels: {
      type: 'object',
      required: ['fr', 'en'],
      properties: { fr: { type: 'string' }, en: { type: 'string' } },
    },
    approvalId: ApprovalIdProperty,
  },
} as const;

export const MergeSettingProposalBodySchema = {
  type: 'object',
  required: ['into'],
  properties: { into: { type: 'string', description: 'A setting of the list' }, approvalId: ApprovalIdProperty },
} as const;

export const RefuseSettingProposalBodySchema = {
  type: 'object',
  required: ['reason'],
  properties: { reason: { type: 'string' }, approvalId: ApprovalIdProperty },
} as const;

/** The decided proposal: `{ id, outcome, setting }`; a refusal named by its rule otherwise (ADR 124). */
export const DecideSettingProposalResSchema = {
  200: {
    type: 'object',
    required: ['id', 'outcome', 'setting'],
    properties: {
      id: { type: 'string' },
      outcome: { type: 'string', enum: ['accepted', 'merged', 'refused'] },
      setting: { type: ['string', 'null'], description: 'The setting the listings that proposed it now have' },
    },
  },
  401: NamedRefusalSchema,
  403: NamedRefusalSchema,
  404: NamedRefusalSchema,
  422: NamedRefusalSchema,
} as const;

/** The queue of proposed settings, the oldest first (ADR 124). */
export const ListSettingProposalsResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['id', 'wording', 'family', 'openedAt', 'listings', 'digest'],
      properties: {
        id: { type: 'string' },
        wording: { type: 'string' },
        family: { type: 'string' },
        openedAt: { type: 'string' },
        listings: {
          type: 'array',
          items: {
            type: 'object',
            required: ['id', 'title', 'hostId'],
            properties: { id: { type: 'string' }, title: { type: 'string' }, hostId: { type: 'string' } },
          },
        },
        digest: { type: 'string', description: 'What an approval of a decision on the proposal binds (ADR 117)' },
      },
    },
  },
  401: RefusedSchema,
  403: RefusedSchema,
} as const;

/** The list of settings (ADR 122, ADR 124), family by family, labelled in the reader's language. */
export const GetListingSettingsResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['family', 'label', 'settings'],
      properties: {
        family: { type: 'string', description: 'surroundings, view, nearby or place' },
        label: { type: 'string' },
        settings: {
          type: 'array',
          items: {
            type: 'object',
            required: ['name', 'label'],
            properties: { name: { type: 'string' }, label: { type: 'string' } },
          },
        },
      },
    },
  },
} as const;

/** The title and the description a listing has in one language. */
const TranslationSchema = {
  type: 'object',
  required: ['language', 'title', 'description'],
  properties: { language: { type: 'string' }, title: { type: 'string' }, description: { type: 'string' } },
} as const;

export const GetListingTranslationsResSchema = {
  200: { type: 'array', items: TranslationSchema },
  403: RefusedSchema,
  404: RefusedSchema,
} as const;

export const GetMyListingsResSchema = {
  200: { type: 'array', items: ListingSchema },
  401: RefusedSchema,
  403: RefusedSchema,
} as const;

/** The values a step of the checklist reports, each one only on the steps that hold it; a nested value is answered as it is. */
const ChecklistCurrentSchema = {
  type: 'object',
  properties: Object.fromEntries(
    [
      'city',
      'country',
      'latitude',
      'longitude',
      'capacity',
      'bedrooms',
      'beds',
      'bathrooms',
      'amenities',
      'nightlyPrice',
      'free',
      'freeMaxNights',
      'freeCardRequired',
      'cleaningFee',
      'currency',
      'touristTax',
      'cancellationPolicy',
      'bookingMode',
      'minNights',
      'maxNights',
      'pets',
      'smoking',
      'events',
      'checkInFrom',
      'checkOutBefore',
      'title',
      'description',
      'language',
      'photos',
      'registrationNumber',
      'requiredByTown',
      'status',
    ].map(name => [name, {}]),
  ),
} as const;

const ChecklistQuestionSchema = {
  type: ['object', 'null'],
  required: ['step', 'question', 'kind'],
  properties: {
    step: { type: 'string' },
    question: { type: 'string' },
    kind: { type: 'string', enum: ['choice', 'multi_choice', 'number', 'text', 'address', 'upload', 'confirm'] },
    options: {
      type: 'array',
      items: {
        type: 'object',
        required: ['value', 'label'],
        properties: { value: { type: 'string' }, label: { type: 'string' } },
      },
    },
    fields: {
      type: 'array',
      items: {
        type: 'object',
        required: ['name', 'label'],
        properties: {
          name: { type: 'string' },
          label: { type: 'string' },
          unit: { type: 'string' },
          min: { type: 'number' },
          max: { type: 'number' },
        },
      },
    },
    suggested: { type: 'object', required: ['value', 'reason'], properties: { value: {}, reason: { type: 'string' } } },
    url: { type: 'string' },
    tool: { type: 'string' },
    acceptedMimeTypes: { type: 'array', items: { type: 'string' } },
    maxFileSizeBytes: { type: 'integer' },
    remainingSlots: { type: 'integer' },
    fallbackTool: { type: 'string' },
    fallbackUrl: { type: 'string' },
  },
} as const;

/** The checklist of a listing's journey towards its publication (the assistant's guide), or of the journey before the draft. */
export const GetListingChecklistResSchema = {
  200: {
    type: 'object',
    required: [
      'listingId',
      'status',
      'digest',
      'language',
      'progress',
      'steps',
      'publishBlockers',
      'next',
      'preview',
      'links',
    ],
    properties: {
      listingId: { type: ['string', 'null'] },
      status: { type: ['string', 'null'] },
      digest: { type: ['string', 'null'] },
      language: { type: 'string' },
      progress: {
        type: 'object',
        required: ['done', 'total'],
        properties: { done: { type: 'number' }, total: { type: 'number' } },
      },
      steps: {
        type: 'array',
        items: {
          type: 'object',
          required: ['key', 'state', 'required', 'current', 'tool'],
          properties: {
            key: { type: 'string' },
            state: { type: 'string', enum: ['done', 'defaulted', 'missing', 'blocked'] },
            required: { type: 'boolean' },
            current: ChecklistCurrentSchema,
            tool: { type: 'string' },
            suggested: {
              type: 'object',
              description: 'A value Akoste advises, and why; never a publish blocker',
              required: ['value', 'reason'],
              properties: { value: {}, reason: { type: 'string' } },
            },
          },
        },
      },
      publishBlockers: {
        type: 'array',
        items: {
          type: 'object',
          required: ['code', 'message', 'resolvedBy'],
          properties: {
            code: { type: 'string' },
            message: { type: 'string' },
            resolvedBy: { type: 'string', enum: ['host', 'assistant', 'site'] },
          },
        },
      },
      next: ChecklistQuestionSchema,
      preview: {
        type: ['object', 'null'],
        required: ['url', 'coverPhoto', 'summary'],
        properties: { url: { type: 'string' }, coverPhoto: { type: ['string', 'null'] }, summary: { type: 'string' } },
      },
      links: {
        type: 'object',
        required: ['edit', 'photos', 'account', 'preview'],
        properties: {
          edit: { type: 'string' },
          photos: { type: 'string' },
          account: { type: 'string' },
          preview: { type: 'string' },
        },
      },
    },
  },
  401: RefusedSchema,
  404: RefusedSchema,
  409: RefusedSchema,
} as const;

/** The steps the host chose to leave for later, comma-separated: `?skip=photos,amenities`. */
export const GetListingChecklistQuerySchema = {
  type: 'object',
  properties: { skip: { type: 'string' } },
} as const;
