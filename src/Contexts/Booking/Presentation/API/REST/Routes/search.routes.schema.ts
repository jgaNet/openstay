/**
 * The search's query string is checked for its shape only: each parameter is text when it is given. Which
 * searches make sense (a city, an area or a region, a region from the list, an area's four edges in range and in order, dates given in pairs,
 * a stay of a night, a number of guests of 1 or more, a highest price of 0 or more, amenities and settings from their lists, pets
 * true or false, the free, instant and verified filters true or false, a cancellation of flexible or moderate, a lowest rating from 1 to 5,
 * a sort of default or rating, an example filter of `only`) is the domain's to refuse, as a 400 that names the rule.
 */
export const SearchQuerySchema = {
  type: 'object',
  properties: {
    city: { type: 'string' },
    south: { type: 'string' },
    west: { type: 'string' },
    north: { type: 'string' },
    east: { type: 'string' },
    region: {
      type: 'string',
      description:
        "A region or a département of France by its ISO 3166-2 code (FR-BRE, FR-NOR, FR-971…; FR-29, FR-74, FR-2A): the listings whose address's postal code starts with one of its départements' numbers",
    },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'string' },
    maxPrice: { type: 'string' },
    currency: { type: 'string' },
    display: { type: 'string' },
    amenities: { type: 'string' },
    settings: {
      type: 'string',
      description:
        'Comma-separated settings a listing must all have, from the closed list (seaside, countryside, city, sea-view, cabin…; ADR 122).',
    },
    pets: { type: 'string' },
    free: {
      type: 'string',
      description:
        'Set to `true` to find only the listings hosted for free: no price, a stay on request, an introduction asked.',
    },
    venues: {
      type: 'string',
      description: 'Set to `true` to find only the event venues: let by the day, 1 to 3 days, on request.',
    },
    eventType: {
      type: 'string',
      description: 'One event, as GET /event-types lists them: only the venues that take it.',
    },
    instant: {
      type: 'string',
      description: 'Set to `true` to find only the listings booked at once, without a request for the host to accept.',
    },
    cancellation: {
      type: 'string',
      description:
        'The strictest cancellation policy kept: `flexible` keeps the flexible listings, `moderate` the flexible and the moderate ones.',
    },
    verified: {
      type: 'string',
      description: 'Set to `true` to find only the listings an administrator verified.',
    },
    minRating: {
      type: 'string',
      description:
        'The lowest overall rating kept, from 1 to 5 (4.5 keeps the listings rated 4.5 or more); a listing with no review yet is left out.',
    },
    deals: {
      type: 'string',
      description:
        'Set to `true` to find only the listings whose price for the stay has a discount (a weekly, monthly or last-minute one): a search with dates only.',
    },
    writtenIn: {
      type: 'string',
      description:
        "A language's ISO 639-1 code (en, fr, de…): only the listings written in it, their own text or a translation their host gave; each is answered in it.",
    },
    sort: {
      type: 'string',
      description:
        "default, rating (the best rated first), price (the lowest first: the whole stay's price with dates, the nightly price without) or distance (the nearest first from the centre of the area searched, or the quickest to reach with a journey; an area or a journey is needed).",
    },
    travelFrom: {
      type: 'string',
      description:
        'The point a journey starts from, `latitude,longitude` in degrees: with travelMinutes, only the listings that journey reaches in time are found, each with its travelMinutes. Without an area, the search looks as far as the journey could go.',
    },
    travelMinutes: {
      type: 'string',
      description: 'The longest journey kept, a whole number of minutes from 1 to 240, with travelFrom.',
    },
    travelMode: {
      type: 'string',
      description:
        'How the journey is made: driving (the default), cycling, walking, or transit (the SNCF trains and coaches, worked out from their published timetable: leaving on the morning of the arrival day, or now without dates, the wait for the first train, the changes and the way to and from the stations included, which is estimated). A server with no travel-time service for the mode refuses the journey (TravelTimesNotConfigured).',
    },
    example: {
      type: 'string',
      description:
        'Set to `only` to see only example listings: listings that show what Akoste looks like and cannot be booked. Without it, example listings are left out.',
    },
  },
} as const;

// A refused search names the rule it broke (error), which a client translates, beside a message in English.
const RefusedSchema = {
  type: 'object',
  required: ['error', 'message'],
  properties: { error: { type: 'string' }, message: { type: 'string' } },
} as const;

const ListingSchema = {
  type: 'object',
  required: [
    'id',
    'hostId',
    'title',
    'description',
    'language',
    'defaultLanguage',
    'city',
    'country',
    'capacity',
    'nightlyPrice',
    'free',
    'freeMaxNights',
    'freeCardRequired',
    'venue',
    'currency',
    'cleaningFee',
    'cancellationPolicy',
    'bookingMode',
    'status',
    'verified',
    'verifiedAt',
    'example',
    'photos',
    'location',
  ],
  properties: {
    id: { type: 'string' },
    hostId: { type: 'string' },
    title: { type: 'string' },
    description: { type: 'string' },
    language: { type: 'string' },
    defaultLanguage: { type: 'string' },
    city: { type: 'string' },
    country: { type: 'string' },
    capacity: { type: 'number' },
    nightlyPrice: { type: 'number', description: 'In cents; 0 for a listing hosted for free' },
    free: { type: 'boolean', description: 'Whether the host hosts for free: nothing is paid, the stay is on request' },
    freeMaxNights: {
      type: ['integer', 'null'],
      description: 'The longest free stay, in nights; null for a paid listing',
    },
    freeCardRequired: {
      type: 'boolean',
      description: 'Whether the host asks for a card verified at the provider, never charged, before a free stay',
    },
    venue: {
      type: ['object', 'null'],
      description:
        'What the listing is as an event venue: the people it receives, those it sleeps, the events it takes, the deposit held; null for a home',
      required: ['attendees', 'sleeps', 'eventTypes', 'deposit'],
      properties: {
        attendees: { type: 'integer' },
        sleeps: { type: 'integer' },
        eventTypes: { type: 'array', items: { type: 'string' } },
        deposit: { type: 'integer' },
      },
    },
    currency: { type: 'string' },
    cleaningFee: { type: 'number' },
    cancellationPolicy: { type: 'string', enum: ['flexible', 'moderate', 'strict'] },
    bookingMode: {
      type: 'string',
      enum: ['instant', 'request'],
      description: 'instant: booked at once; request: its host accepts or declines the booking first',
    },
    status: { type: 'string', enum: ['draft', 'published', 'suspended', 'archived'] },
    verified: { type: 'boolean' },
    verifiedAt: { type: ['string', 'null'] },
    example: {
      type: 'boolean',
      description:
        'Whether its host’s account is a demo account: an example listing, which shows Akoste and is quoted, held or booked by nobody',
    },
    settings: {
      type: 'array',
      items: { type: 'string' },
      description: 'Where it is and what kind of place it is, from the closed list of settings (ADR 122)',
    },
    photos: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'url', 'type', 'size', 'addedAt'],
        properties: {
          id: { type: 'string' },
          url: { type: 'string' },
          type: { type: 'string' },
          size: { type: 'integer' },
          addedAt: { type: 'string' },
        },
      },
    },
    location: {
      type: ['object', 'null'],
      required: ['latitude', 'longitude', 'withinMetres'],
      properties: { latitude: { type: 'number' }, longitude: { type: 'number' }, withinMetres: { type: 'integer' } },
      description:
        'Where the listing is on the map, in degrees, as anyone reads it (ADR 115): a home moved from the point its host set by at most withinMetres (100), a unit of a room type exactly (0); null until it is placed',
    },
    travelMinutes: {
      type: 'integer',
      description:
        'With a journey searched (travelFrom, travelMinutes), how many minutes it takes to the listing, as the travel-time service answers it, or estimated from the distance and the surroundings when no road service is configured (travelEstimated)',
    },
    travelEstimated: {
      type: 'boolean',
      description:
        'With a journey searched, true when its minutes are estimated (ADR 178): the straight line made 30 % longer at the usual speed of the mode, longer in the mountains, around water or in a town by car; travelDirections times it to the minute',
    },
    travelAdvice: {
      type: 'array',
      items: { type: 'string', enum: ['Mountains', 'Island', 'Water', 'City'] },
      description:
        'With a journey searched, what to check on the way, from the settings the host declared: Mountains (winding roads, snow in winter), Island (a bridge or a ferry and its times), Water (a bay, a lake or a river to go around), City (traffic and parking, by car)',
    },
    travelDirections: {
      type: 'string',
      description:
        'With a journey searched, the way to the listing on Google Maps by the same mode, to time it to the minute: to its surroundings only (about a kilometre) when its host keeps its exact place to the travellers who booked',
    },
    indicative: {
      type: 'object',
      required: ['currency', 'nightlyPrice', 'rate'],
      properties: {
        currency: { type: 'string', enum: ['CHF', 'EUR', 'GBP', 'JPY'] },
        nightlyPrice: { type: 'number' },
        rate: { type: 'number' },
      },
    },
    rating: {
      type: ['object', 'null'],
      required: ['cleanliness', 'accuracy', 'communication', 'overall', 'count'],
      properties: {
        cleanliness: { type: 'number' },
        accuracy: { type: 'number' },
        communication: { type: 'number' },
        overall: { type: 'number' },
        count: { type: 'integer' },
      },
    },
  },
} as const;

export const SearchListingsResSchema = {
  200: {
    type: 'array',
    items: ListingSchema,
    headers: {
      type: 'object',
      properties: { 'X-Order': { type: 'string', enum: ['rating', 'default'] } },
    },
    description: 'The listings found, in the order the search states, which the X-Order header names',
  },
  400: { ...RefusedSchema, description: 'A search that makes no sense; error names the rule it broke' },
} as const;

/** A listing the search shows, as the index answers it (ADR 136): its page reads the rest of it from GET /listings/{id}. */
const ListingIndexEntrySchema = {
  type: 'object',
  required: ['id', 'title', 'city', 'country', 'rating'],
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    city: { type: 'string' },
    country: { type: 'string' },
    rating: ListingSchema.properties.rating,
  },
} as const;

export const ListingIndexResSchema = {
  200: {
    type: 'array',
    items: ListingIndexEntrySchema,
    description: 'Every listing the search shows, wherever it is, in the order the search states',
  },
  400: { ...RefusedSchema, description: 'Never answered: the index refuses nothing' },
} as const;
