/**
 * The shapes of the trips' routes (ADR 179). A body is refused by the transport for its shape only (API-BODY-SHAPE): which values are
 * allowed — a name's length, a day, a time, a link — is the trip's to decide, and its refusal is named.
 */
const Refused = { type: 'object', properties: { message: { type: 'string' }, error: { type: 'string' } } } as const;

const PlaceSchema = {
  type: 'object',
  required: ['name'],
  properties: { name: { type: 'string' }, lat: { type: ['number', 'null'] }, lng: { type: ['number', 'null'] } },
} as const;

const StageBodyProperties = {
  place: PlaceSchema,
  checkIn: { type: 'string' },
  checkOut: { type: 'string' },
} as const;

/** The days and hours a thing to do can be done in, as its source gave them (the storm fresh-proposals). */
const VisitHoursBody = {
  type: 'object',
  required: ['day'],
  properties: { day: { type: 'string' }, opens: { type: ['string', 'null'] }, closes: { type: ['string', 'null'] } },
} as const;
const VisitHoursView = {
  type: 'object',
  required: ['day', 'opens', 'closes'],
  properties: { day: { type: 'string' }, opens: { type: ['string', 'null'] }, closes: { type: ['string', 'null'] } },
} as const;
const WindowView = {
  anyOf: [{ type: 'array', items: VisitHoursView }, { type: 'null' }],
  description:
    'The days, with their hours, it can be moved within, as its source gave them when it was kept; none: any day',
} as const;

const VisitChangeProperties = {
  title: { type: 'string' },
  kind: { type: ['string', 'null'] },
  day: { type: 'string' },
  time: { type: ['string', 'null'] },
  duration: { type: ['integer', 'null'] },
  place: { anyOf: [PlaceSchema, { type: 'null' }] },
  note: { type: ['string', 'null'] },
  url: { type: ['string', 'null'] },
  reservation: { type: ['string', 'null'] },
  reservationRef: { type: ['string', 'null'] },
} as const;

const VisitBodyProperties = {
  ...VisitChangeProperties,
  window: {
    anyOf: [{ type: 'array', items: VisitHoursBody }, { type: 'null' }],
    description:
      'The days, with their hours, it can be done in, as its source gives them: it is kept and moved within them',
  },
  sourceId: {
    type: ['string', 'null'],
    description:
      'The id of the card it is kept from (get_stage_sights, search_activities): its shared guides are offered',
  },
} as const;

const BookedElsewhereSchema = {
  anyOf: [
    {
      type: 'object',
      properties: {
        name: { type: ['string', 'null'] },
        address: { type: ['string', 'null'] },
        reference: { type: ['string', 'null'] },
      },
    },
    { type: 'null' },
  ],
} as const;

export const TripParamsSchema = { type: 'object', required: ['id'], properties: { id: { type: 'string' } } } as const;
export const StageParamsSchema = {
  type: 'object',
  required: ['id', 'stageId'],
  properties: { id: { type: 'string' }, stageId: { type: 'string' } },
} as const;
export const VisitParamsSchema = {
  type: 'object',
  required: ['id', 'visitId'],
  properties: { id: { type: 'string' }, visitId: { type: 'string' } },
} as const;
export const SuggestionParamsSchema = {
  type: 'object',
  required: ['id', 'suggestionId'],
  properties: { id: { type: 'string' }, suggestionId: { type: 'string' } },
} as const;
export const ProposalParamsSchema = {
  type: 'object',
  required: ['id', 'stageId', 'proposalId'],
  properties: { id: { type: 'string' }, stageId: { type: 'string' }, proposalId: { type: 'string' } },
} as const;
export const ActivityParamsSchema = {
  type: 'object',
  required: ['activityId'],
  properties: { activityId: { type: 'string' } },
} as const;
export const MemberParamsSchema = {
  type: 'object',
  required: ['id', 'accountId'],
  properties: { id: { type: 'string' }, accountId: { type: 'string' } },
} as const;
export const InvitationParamsSchema = {
  type: 'object',
  required: ['invitation'],
  properties: { invitation: { type: 'string' } },
} as const;
export const CalendarParamsSchema = {
  type: 'object',
  required: ['secret'],
  properties: { secret: { type: 'string' } },
} as const;

export const CreateTripBodySchema = {
  type: 'object',
  required: ['name'],
  properties: {
    name: { type: 'string' },
    from: { type: 'string' },
    to: { type: 'string' },
    stages: {
      type: 'array',
      items: { type: 'object', required: ['place', 'checkIn', 'checkOut'], properties: StageBodyProperties },
    },
  },
} as const;

export const ChangeTripBodySchema = {
  type: 'object',
  properties: { name: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' } },
} as const;

export const AddStageBodySchema = {
  type: 'object',
  required: ['place', 'checkIn', 'checkOut'],
  properties: StageBodyProperties,
} as const;
/**
 * How the caller comes to the trip and leaves it (each part optional, null to forget it): the shape only; which ways to travel
 * and which times are allowed is the trip's to decide.
 */
export const SetJourneyEndsBodySchema = {
  type: 'object',
  properties: {
    startPlace: { anyOf: [PlaceSchema, { type: 'null' }] },
    startMode: { type: ['string', 'null'], description: 'car, train, plane, bus, boat, bike or walk' },
    startTime: { type: ['string', 'null'], description: 'HH:MM, when they set off for the first stage' },
    endPlace: { anyOf: [PlaceSchema, { type: 'null' }] },
    endMode: { type: ['string', 'null'], description: 'car, train, plane, bus, boat, bike or walk' },
    endTime: { type: ['string', 'null'], description: 'HH:MM, when they set off from the last stage' },
  },
} as const;
export const ChangeStageBodySchema = {
  type: 'object',
  properties: {
    ...StageBodyProperties,
    bookedElsewhere: BookedElsewhereSchema,
    guide: {
      type: ['string', 'null'],
      description: 'What is worth knowing at this stage, in plain text; replaces its guide, null or empty clears it',
    },
  },
} as const;
/** A stage moved (ADR 228): the shape only; which strategy and which dates are allowed is the trip's to decide. */
const RescheduleProperties = {
  checkIn: { type: 'string' },
  checkOut: { type: 'string' },
  following: { type: 'string', description: 'keep (the default), shift or adjust' },
  extendTrip: { type: 'boolean' },
  moveVisits: { type: 'boolean' },
} as const;
export const RescheduleStageBodySchema = {
  type: 'object',
  required: ['checkIn'],
  properties: RescheduleProperties,
} as const;
export const PreviewStageMoveQuerySchema = {
  type: 'object',
  required: ['checkIn'],
  properties: RescheduleProperties,
} as const;
const Span = { type: 'object', properties: { checkIn: { type: 'string' }, checkOut: { type: 'string' } } } as const;
const Moved = {
  stagesMoved: {
    type: 'array',
    items: {
      type: 'object',
      properties: { stageId: { type: 'string' }, place: { type: 'string' }, before: Span, after: Span },
    },
  },
  visitsMoved: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        visitId: { type: 'string' },
        title: { type: 'string' },
        before: { type: 'string' },
        after: { type: 'string' },
      },
    },
  },
  tripDays: {
    type: ['object', 'null'],
    properties: {
      before: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } } },
      after: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } } },
    },
  },
} as const;
/** What a move would do, or the rule that would refuse it (`possible: false`); nothing is changed. */
export const PreviewStageMoveResSchema = {
  200: {
    type: 'object',
    required: ['possible'],
    properties: {
      possible: { type: 'boolean' },
      from: { type: 'string' },
      to: { type: 'string' },
      stages: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            place: { type: 'string' },
            checkIn: { type: 'string' },
            checkOut: { type: 'string' },
          },
        },
      },
      ...Moved,
      error: { type: 'string' },
      message: { type: 'string' },
      context: { type: 'object', additionalProperties: true },
    },
  },
} as const;
/** The points of a journey in turn, `lat,lng` separated by `;`, an unknown point left empty; the mode, driving unless said (ADR 229). */
export const TravelLegsQuerySchema = {
  type: 'object',
  required: ['points'],
  properties: { points: { type: 'string' }, mode: { type: 'string' } },
} as const;
const Leg = {
  type: 'object',
  required: ['distanceKm', 'minutes', 'mode', 'source', 'estimated'],
  properties: {
    distanceKm: { type: ['number', 'null'] },
    minutes: { type: ['integer', 'null'] },
    mode: { type: 'string' },
    source: { type: 'string' },
    estimated: { type: 'boolean' },
  },
} as const;
export const TravelLegsResSchema = {
  200: { type: 'object', required: ['legs'], properties: { legs: { type: 'array', items: Leg } } },
} as const;
export const AttachBookingBodySchema = {
  type: 'object',
  required: ['bookingId'],
  properties: { bookingId: { type: 'string' } },
} as const;

export const AddVisitsBodySchema = {
  type: 'object',
  required: ['visits'],
  properties: {
    visits: { type: 'array', items: { type: 'object', required: ['title', 'day'], properties: VisitBodyProperties } },
  },
} as const;
export const SuggestVisitsBodySchema = {
  type: 'object',
  required: ['suggestions'],
  properties: {
    suggestions: {
      type: 'array',
      items: {
        type: 'object',
        required: ['stageId', 'title', 'reason'],
        properties: {
          stageId: { type: 'string' },
          title: { type: 'string' },
          kind: { type: ['string', 'null'] },
          day: { type: ['string', 'null'] },
          time: { type: ['string', 'null'] },
          duration: { type: ['integer', 'null'] },
          place: { anyOf: [PlaceSchema, { type: 'null' }] },
          note: { type: ['string', 'null'] },
          url: { type: ['string', 'null'] },
          sourceId: {
            type: ['string', 'null'],
            description: 'The id of the card it is proposed from, as get_stage_sights or search_activities gave it',
          },
          reason: { type: 'string' },
        },
      },
    },
  },
} as const;
/** A companion invited by email (ADR 237): whether it is an address is the domain's to say. */
export const InviteCompanionBodySchema = {
  type: 'object',
  required: ['email'],
  properties: { email: { type: 'string', description: 'The address of the companion invited' } },
} as const;
export const KeepSuggestionBodySchema = {
  anyOf: [{ type: 'object', properties: { day: { type: ['string', 'null'] } } }, { type: 'null' }],
} as const;
export const ChangeVisitBodySchema = { type: 'object', properties: VisitChangeProperties } as const;
/** A visit marked done, or not done again. */
export const MarkVisitDoneBodySchema = {
  type: 'object',
  required: ['done'],
  properties: { done: { type: 'boolean', description: 'Whether the visit is done' } },
} as const;

export const RemindVisitBodySchema = {
  type: 'object',
  required: ['minutes'],
  properties: {
    minutes: {
      type: ['integer', 'null'],
      description: "Minutes before the visit's time their calendar of the trip warns them: 15, 30 or 60; null for none",
    },
  },
} as const;

const PlaceView = {
  type: 'object',
  required: ['name', 'lat', 'lng'],
  properties: { name: { type: 'string' }, lat: { type: ['number', 'null'] }, lng: { type: ['number', 'null'] } },
} as const;

const VisitView = {
  type: 'object',
  required: [
    'id',
    'title',
    'kind',
    'day',
    'time',
    'duration',
    'place',
    'note',
    'url',
    'reservation',
    'reservationRef',
    'window',
    'done',
    'addedBy',
  ],
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    kind: { type: 'string' },
    day: { type: 'string' },
    time: { type: ['string', 'null'] },
    duration: { type: ['integer', 'null'] },
    place: { anyOf: [PlaceView, { type: 'null' }] },
    note: { type: ['string', 'null'] },
    url: { type: ['string', 'null'] },
    reservation: { type: 'string' },
    reservationRef: { type: ['string', 'null'] },
    window: WindowView,
    done: { type: 'boolean', description: 'Whether a member marked it done: a step of the day validated' },
    addedBy: { type: 'string' },
    sourceId: {
      type: ['string', 'null'],
      description: 'The card it was kept from: get_shared_visit_guides offers the guides others shared of it',
    },
    reminder: {
      type: ['integer', 'null'],
      description:
        "The caller's own reminder: minutes before the visit's time their calendar of the trip warns them, or null",
    },
    guide: {
      description: "What the visit's guide is, when it has one; get_trip_visit_guide reads it all",
      anyOf: [
        {
          type: 'object',
          required: ['guideId', 'language', 'title', 'steps', 'minutes', 'version'],
          properties: {
            guideId: { type: 'string' },
            language: { type: 'string' },
            title: { type: 'string' },
            steps: { type: 'integer' },
            minutes: { type: 'integer' },
            completedSteps: { type: 'integer', description: 'How many of its steps the reader finished' },
            version: { type: 'integer' },
          },
        },
        { type: 'null' },
      ],
    },
  },
} as const;

const StageView = {
  type: 'object',
  required: ['id', 'place', 'checkIn', 'checkOut', 'nights', 'addedBy', 'bookedElsewhere', 'guide', 'booking'],
  properties: {
    id: { type: 'string' },
    place: PlaceView,
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    nights: { type: 'integer' },
    addedBy: { type: 'string' },
    guide: {
      type: ['string', 'null'],
      description: 'What is worth knowing at this stage, in plain text; null when none is',
    },
    bookedElsewhere: {
      anyOf: [
        {
          type: 'object',
          required: ['name', 'address', 'reference'],
          properties: {
            name: { type: ['string', 'null'] },
            address: { type: ['string', 'null'] },
            reference: { type: ['string', 'null'] },
          },
        },
        { type: 'null' },
      ],
    },
    booking: {
      anyOf: [
        {
          type: 'object',
          required: ['id', 'status', 'cancelled', 'listingId', 'listingTitle'],
          properties: {
            id: { type: 'string' },
            status: { type: ['string', 'null'] },
            cancelled: { type: 'boolean' },
            listingId: { type: ['string', 'null'] },
            listingTitle: { type: ['string', 'null'] },
          },
        },
        { type: 'null' },
      ],
    },
  },
} as const;

const SummaryProperties = {
  id: { type: 'string' },
  name: { type: 'string' },
  from: { type: 'string' },
  to: { type: 'string' },
  ownerId: { type: 'string' },
} as const;

export const ListTripsResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['id', 'name', 'from', 'to', 'ownerId', 'stages', 'visits', 'members'],
      properties: {
        ...SummaryProperties,
        stages: { type: 'integer' },
        visits: { type: 'integer' },
        members: { type: 'integer' },
      },
    },
  },
  401: Refused,
} as const;

const SuggestionView = {
  type: 'object',
  required: [
    'id',
    'stageId',
    'title',
    'kind',
    'day',
    'time',
    'duration',
    'place',
    'note',
    'url',
    'reason',
    'suggestedBy',
    'assistant',
  ],
  properties: {
    id: { type: 'string' },
    stageId: { type: 'string' },
    title: { type: 'string' },
    kind: { type: 'string' },
    day: { type: ['string', 'null'] },
    time: { type: ['string', 'null'] },
    duration: { type: ['integer', 'null'] },
    place: { anyOf: [PlaceView, { type: 'null' }] },
    note: { type: ['string', 'null'] },
    url: { type: ['string', 'null'] },
    reason: { type: 'string' },
    suggestedBy: { type: 'string' },
    assistant: { type: ['string', 'null'] },
  },
} as const;

export const GetTripResSchema = {
  200: {
    type: 'object',
    required: [
      'id',
      'name',
      'from',
      'to',
      'ownerId',
      'invitation',
      'invitationUrl',
      'createdAt',
      'members',
      'stages',
      'visits',
      'suggestions',
      'reviews',
      'share',
    ],
    properties: {
      ...SummaryProperties,
      invitation: { type: 'string' },
      invitationUrl: { type: 'string' },
      createdAt: { type: 'string' },
      members: {
        type: 'array',
        items: {
          type: 'object',
          required: [
            'accountId',
            'name',
            'owner',
            'joinedAt',
            'startPlace',
            'startMode',
            'startTime',
            'endPlace',
            'endMode',
            'endTime',
          ],
          properties: {
            accountId: { type: 'string' },
            name: { type: ['string', 'null'] },
            owner: { type: 'boolean' },
            joinedAt: { type: 'string' },
            startPlace: { anyOf: [PlaceSchema, { type: 'null' }] },
            startMode: { type: ['string', 'null'] },
            startTime: { type: ['string', 'null'] },
            endPlace: { anyOf: [PlaceSchema, { type: 'null' }] },
            endMode: { type: ['string', 'null'] },
            endTime: { type: ['string', 'null'] },
          },
        },
      },
      stages: {
        type: 'array',
        items: StageView,
      },
      visits: { type: 'array', items: VisitView },
      suggestions: { type: 'array', items: SuggestionView },
      reviews: {
        type: 'array',
        description: "Each member's review of the trip, the earliest first; a member who gave none is not there",
        items: {
          type: 'object',
          required: ['accountId', 'rating', 'comment', 'at'],
          properties: {
            accountId: { type: 'string' },
            rating: { type: 'integer', description: 'From 1 to 5 stars' },
            comment: { type: ['string', 'null'] },
            at: { type: 'string', description: 'When they last said it, an ISO instant' },
          },
        },
      },
      share: {
        anyOf: [
          {
            type: 'object',
            required: ['key'],
            properties: {
              key: { type: 'string', description: 'The key anyone reads the trip by at /trips/shared/{key}' },
            },
          },
          { type: 'null' },
        ],
        description: 'Its public link while it is shared; null when it is not',
      },
    },
  },
  401: Refused,
  403: Refused,
  404: Refused,
} as const;

export const GetTripInvitationResSchema = {
  200: {
    type: 'object',
    required: ['id', 'name', 'from', 'to', 'members'],
    properties: {
      id: { type: 'string' },
      name: { type: 'string' },
      from: { type: 'string' },
      to: { type: 'string' },
      members: { type: 'integer' },
    },
  },
  404: Refused,
} as const;

/** A member's review of a trip (the storm trip-review): how many stars and whether the comment is too long are the domain's to decide. */
export const ReviewTripBodySchema = {
  type: 'object',
  required: ['rating'],
  properties: {
    rating: { type: 'number', description: 'From 1 to 5 whole stars' },
    comment: {
      type: ['string', 'null'],
      description: 'What they say of the trip, at most 2000 characters; empty or null for none',
    },
  },
} as const;

export const SharedTripParamsSchema = {
  type: 'object',
  required: ['key'],
  properties: { key: { type: 'string' } },
} as const;

/** A trip as its public link shows it to anyone (the storm trip-review): nothing of its members but how many and their reviews. */
export const GetSharedTripResSchema = {
  200: {
    type: 'object',
    required: ['name', 'from', 'to', 'stages', 'visits', 'members', 'reviews', 'rating'],
    properties: {
      name: { type: 'string' },
      from: { type: 'string' },
      to: { type: 'string' },
      stages: {
        type: 'array',
        items: {
          type: 'object',
          required: ['place', 'checkIn', 'checkOut', 'nights'],
          properties: {
            place: { type: 'string', description: "The place's name" },
            checkIn: { type: 'string' },
            checkOut: { type: 'string' },
            nights: { type: 'integer' },
          },
        },
      },
      visits: {
        type: 'array',
        items: {
          type: 'object',
          required: ['day', 'time', 'title', 'kind', 'place', 'done'],
          properties: {
            day: { type: 'string' },
            time: { type: ['string', 'null'] },
            title: { type: 'string' },
            kind: { type: 'string' },
            place: { type: ['string', 'null'], description: "The place's name" },
            done: { type: 'boolean' },
          },
        },
      },
      members: { type: 'integer', description: 'How many travelled' },
      reviews: {
        type: 'array',
        items: {
          type: 'object',
          required: ['rating', 'comment', 'at', 'author'],
          properties: {
            rating: { type: 'integer' },
            comment: { type: ['string', 'null'] },
            at: { type: 'string' },
            author: { type: ['string', 'null'], description: 'A first name and an initial, or none' },
          },
        },
      },
      rating: {
        type: 'object',
        required: ['average', 'count'],
        properties: {
          average: {
            type: ['number', 'null'],
            description: 'The average of their stars, to one decimal; none before any review',
          },
          count: { type: 'integer' },
        },
      },
    },
  },
  404: Refused,
} as const;

const Url = { type: 'object', required: ['url'], properties: { url: { type: 'string' } } } as const;

export const CalendarLinkResSchema = { 200: Url, 401: Refused, 403: Refused, 404: Refused, 422: Refused } as const;

export const InvitationResSchema = {
  200: { type: 'object', required: ['invitation'], properties: { invitation: { type: 'string' } } },
  401: Refused,
  403: Refused,
  404: Refused,
  422: Refused,
} as const;

export const JoinTripResSchema = {
  200: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
  401: Refused,
  404: Refused,
  422: Refused,
} as const;

export const ExportTripCalendarResSchema = {
  200: { type: 'string', description: 'An iCalendar file (RFC 5545), text/calendar' },
  404: Refused,
} as const;

const ForecastDayView = {
  type: 'object',
  required: ['day', 'sky', 'minC', 'maxC', 'rainChance', 'windKmh', 'sunrise', 'sunset'],
  properties: {
    day: { type: 'string' },
    sky: { type: 'string' },
    minC: { type: 'number' },
    maxC: { type: 'number' },
    rainChance: { type: ['number', 'null'] },
    windKmh: { type: ['number', 'null'] },
    sunrise: { type: ['string', 'null'] },
    sunset: { type: ['string', 'null'] },
  },
} as const;

const ForecastHourView = {
  type: 'object',
  required: ['time', 'sky', 'temperatureC', 'rainChance'],
  properties: {
    time: { type: 'string' },
    sky: { type: 'string' },
    temperatureC: { type: 'number' },
    rainChance: { type: ['number', 'null'] },
  },
} as const;

/** What a trip's problems say: each its kind and its day, and what it is about (a stage, a booking, a visit, the nights). */
const ProblemView = {
  type: 'object',
  required: ['kind', 'day'],
  properties: {
    kind: { type: 'string' },
    day: { type: 'string' },
    days: { type: 'array', items: { type: 'string' } },
    stageId: { type: 'string' },
    place: { type: 'string' },
    bookingId: { type: 'string' },
    visitId: { type: 'string' },
    title: { type: 'string' },
    time: { type: ['string', 'null'] },
    /** How the nights could be held, each as the call that would do it (ADR 228). */
    fixes: {
      type: 'array',
      items: {
        type: 'object',
        required: ['kind', 'checkIn', 'checkOut', 'operation', 'arguments'],
        properties: {
          kind: { type: 'string' },
          checkIn: { type: 'string' },
          checkOut: { type: 'string' },
          operation: { type: 'string' },
          arguments: { type: 'object', additionalProperties: true },
        },
      },
    },
  },
} as const;

export const GetTripNowResSchema = {
  200: {
    type: 'object',
    required: [
      'trip',
      'today',
      'localTime',
      'timeZone',
      'phase',
      'stage',
      'nextStage',
      'leaving',
      'visits',
      'weather',
      'weatherMissing',
      'problems',
    ],
    properties: {
      trip: {
        type: 'object',
        required: ['id', 'name', 'from', 'to'],
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          from: { type: 'string' },
          to: { type: 'string' },
        },
      },
      today: { type: 'string' },
      localTime: { type: ['string', 'null'] },
      timeZone: { type: ['string', 'null'] },
      phase: { type: 'string', enum: ['before', 'during', 'after'] },
      stage: { anyOf: [StageView, { type: 'null' }] },
      nextStage: { anyOf: [StageView, { type: 'null' }] },
      leaving: { anyOf: [StageView, { type: 'null' }] },
      visits: { type: 'array', items: VisitView },
      weather: {
        anyOf: [
          {
            type: 'object',
            required: ['place', 'timeZone', 'days', 'hours', 'stages'],
            properties: {
              place: { type: 'string' },
              timeZone: { type: 'string' },
              days: { type: 'array', items: ForecastDayView },
              hours: { type: 'array', items: ForecastHourView },
              stages: {
                type: 'array',
                description:
                  'The forecast where each next stage is, on its own days, for the stages a forecast reaches',
                items: {
                  type: 'object',
                  required: ['stageId', 'place', 'days'],
                  properties: {
                    stageId: { type: 'string' },
                    place: { type: 'string' },
                    days: { type: 'array', items: ForecastDayView },
                  },
                },
              },
            },
          },
          { type: 'null' },
        ],
      },
      weatherMissing: { type: ['string', 'null'] },
      problems: { type: 'array', items: ProblemView },
    },
  },
  401: Refused,
  403: Refused,
  404: Refused,
} as const;

/** The language the events are told in, `fr` or `en` (French otherwise). */
export const StageEventsQuerySchema = {
  type: 'object',
  properties: {
    lang: { type: 'string' },
    again: { type: 'string', description: 'true: what the caller passed on this stage is proposed again' },
    wider: { type: 'string', description: 'true: every circle searched three times as wide' },
  },
} as const;

/** Who a picture found for a place shows, under which licence, and its page (ADR 190); null for the source's own picture. */
const ImageCreditSchema = {
  anyOf: [
    {
      type: 'object',
      required: ['author', 'licence', 'page'],
      properties: {
        author: { type: ['string', 'null'] },
        licence: { type: ['string', 'null'] },
        page: { type: 'string' },
      },
    },
    { type: 'null' },
  ],
} as const;

const StageEventSchema = {
  type: 'object',
  required: ['id', 'title', 'summary', 'kind', 'firstDay', 'lastDay', 'day', 'time', 'endTime', 'place', 'distanceKm', 'imageUrl', 'imageCredit', 'url', 'publisher', 'days', 'underway', 'weather', 'wet'],
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    summary: { type: ['string', 'null'] },
    kind: { type: 'string', description: 'The kind of visit it would be kept as' },
    firstDay: { type: 'string' },
    lastDay: { type: 'string' },
    day: { type: 'string', description: 'The day it would be kept on: its first day within the stay, from today on' },
    time: { type: ['string', 'null'], description: 'HH:MM, local to the place' },
    endTime: { type: ['string', 'null'] },
    place: {
      type: 'object',
      required: ['name', 'lat', 'lng'],
      properties: { name: { type: 'string' }, lat: { type: 'number' }, lng: { type: 'number' } },
    },
    distanceKm: { type: 'number' },
    imageUrl: { type: ['string', 'null'] },
    imageCredit: ImageCreditSchema,
    url: { type: ['string', 'null'] },
    publisher: { type: ['string', 'null'], description: 'Who published it in DATAtourisme, to be credited with it' },
    days: {
      type: 'array',
      items: { type: 'string' },
      description: 'The days it can still be done on, among those asked, `day` first: the one to keep it on is chosen among them',
    },
    underway: { type: 'boolean', description: 'Started today, at the place’s own time, and not over yet' },
    weather: {
      type: ['object', 'null'],
      description: 'The forecast of its day where it is, for the days a forecast covers; null beyond them or without one',
      required: ['sky', 'minC', 'maxC', 'rainChance'],
      properties: {
        sky: { type: 'string', description: 'clear, partlyCloudy, cloudy, fog, drizzle, rain, freezingRain, snow, showers, snowShowers or thunderstorm' },
        minC: { type: 'number' },
        maxC: { type: 'number' },
        rainChance: { type: ['number', 'null'] },
      },
    },
    wet: { type: 'boolean', description: 'Out of doors on a day of rain, showers, freezing rain or storm: proposed after the others' },
  },
} as const; // prettier-ignore

/** The events proposed for a stage (ADR 189), soonest first, and their source, to be credited where they are shown. */
export const StageEventsResSchema = {
  200: {
    type: 'object',
    required: ['stage', 'from', 'to', 'events', 'source'],
    properties: {
      stage: {
        type: 'object',
        required: ['id', 'place', 'checkIn', 'checkOut'],
        properties: {
          id: { type: 'string' },
          place: { type: 'string' },
          checkIn: { type: 'string' },
          checkOut: { type: 'string' },
        },
      },
      from: { type: 'string' },
      to: { type: 'string' },
      events: { type: 'array', items: StageEventSchema },
      source: {
        type: 'object',
        required: ['name', 'licence', 'url'],
        properties: { name: { type: 'string' }, licence: { type: 'string' }, url: { type: 'string' } },
      },
    },
  },
  400: Refused,
  401: Refused,
  403: Refused,
  404: Refused,
} as const;

const StageSightSchema = {
  type: 'object',
  required: ['id', 'title', 'summary', 'kind', 'place', 'distanceKm', 'hoursKnown', 'openDays', 'day', 'imageUrl', 'imageCredit', 'url', 'publisher', 'weather', 'wet'],
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    summary: { type: ['string', 'null'] },
    kind: { type: 'string', description: 'The kind of visit it would be kept as' },
    place: {
      type: 'object',
      required: ['name', 'lat', 'lng'],
      properties: { name: { type: 'string' }, lat: { type: 'number' }, lng: { type: 'number' } },
    },
    distanceKm: { type: 'number' },
    hoursKnown: { type: 'boolean', description: 'Whether its opening hours are known; when not, it is proposed every day' },
    openDays: {
      type: 'array',
      description: 'The days of the stay it is open, with its hours those days (HH:MM, null when not known)',
      items: {
        type: 'object',
        required: ['day', 'opens', 'closes'],
        properties: { day: { type: 'string' }, opens: { type: ['string', 'null'] }, closes: { type: ['string', 'null'] } },
      },
    },
    day: { type: 'string', description: 'The day it is proposed on: the first open day with nothing planned yet, else the first' },
    imageUrl: { type: ['string', 'null'] },
    imageCredit: ImageCreditSchema,
    url: { type: ['string', 'null'] },
    publisher: { type: ['string', 'null'], description: 'Who published it in DATAtourisme, to be credited with it' },
    weather: {
      type: ['object', 'null'],
      description: 'The forecast of its day where it is, for the days a forecast covers; null beyond them or without one',
      required: ['sky', 'minC', 'maxC', 'rainChance'],
      properties: {
        sky: { type: 'string', description: 'clear, partlyCloudy, cloudy, fog, drizzle, rain, freezingRain, snow, showers, snowShowers or thunderstorm' },
        minC: { type: 'number' },
        maxC: { type: 'number' },
        rainChance: { type: ['number', 'null'] },
      },
    },
    wet: { type: 'boolean', description: 'Out of doors on a day of rain, showers, freezing rain or storm: proposed after the others' },
  },
} as const; // prettier-ignore

/** The places to visit proposed for a stage (ADR 189), nearest first, and their source, to be credited where they are shown. */
export const StageSightsResSchema = {
  200: {
    type: 'object',
    required: ['stage', 'from', 'to', 'days', 'sights', 'source'],
    properties: {
      stage: StageEventsResSchema[200].properties.stage,
      from: { type: 'string' },
      to: { type: 'string' },
      days: { type: 'array', items: { type: 'string' } },
      sights: { type: 'array', items: StageSightSchema },
      source: StageEventsResSchema[200].properties.source,
    },
  },
  400: Refused,
  401: Refused,
  403: Refused,
  404: Refused,
} as const;

/** Where an entry was found (ADR 193): the source that gave it, and its id there. */
const SourceSchema = {
  anyOf: [
    {
      type: 'object',
      required: ['provider'],
      properties: { provider: { type: 'string' }, externalId: { type: ['string', 'null'] } },
    },
    { type: 'null' },
  ],
} as const;

export const EntryParamsSchema = {
  type: 'object',
  required: ['entryId'],
  properties: { entryId: { type: 'string' } },
} as const;

/** Something to do kept in the caller's agenda (ADR 193): a visit, and where it was found. The owner is the caller, never given. */
export const AddAgendaEntryBodySchema = {
  type: 'object',
  required: ['title', 'day'],
  properties: { ...VisitBodyProperties, source: SourceSchema },
} as const;
export const ChangeAgendaEntryBodySchema = ChangeVisitBodySchema;
export const AttachAgendaEntryBodySchema = {
  type: 'object',
  required: ['tripId'],
  properties: { tripId: { type: 'string' } },
} as const;

/** The days of a calendar asked for, YYYY-MM-DD. */
export const AgendaQuerySchema = {
  type: 'object',
  properties: { from: { type: 'string' }, to: { type: 'string' } },
} as const;

const AgendaItemSchema = {
  type: 'object',
  required: ['id', 'origin', 'tripId', 'tripName', 'title', 'kind', 'day', 'endDay', 'time', 'duration', 'place', 'note', 'url', 'reservation', 'reservationRef', 'window', 'booked', 'source', 'overlaps', 'guide'],
  properties: {
    id: { type: 'string' },
    origin: { type: 'string', description: 'entry (the caller\'s own), visit or stage (of a trip, read-only here)' },
    tripId: { type: ['string', 'null'] },
    tripName: { type: ['string', 'null'] },
    title: { type: 'string' },
    kind: { type: 'string', description: "A visit's kind, or stage" },
    day: { type: 'string' },
    endDay: { type: ['string', 'null'], description: "A stage's departure" },
    time: { type: ['string', 'null'], description: 'HH:MM, local to the place' },
    duration: { type: ['integer', 'null'] },
    place: { anyOf: [PlaceView, { type: 'null' }] },
    note: { type: ['string', 'null'] },
    url: { type: ['string', 'null'] },
    reservation: { type: 'string' },
    reservationRef: { type: ['string', 'null'] },
    window: WindowView,
    booked: { type: 'boolean' },
    source: SourceSchema,
    overlaps: { type: 'array', items: { type: 'string' }, description: 'The ids of the things at the same time that day' },
    guide: {
      description: "What the guide of an entry of the caller's own is, when it has one; null for a visit or a stage of a trip",
      anyOf: [
        {
          type: 'object',
          required: ['guideId', 'language', 'title', 'steps', 'minutes', 'version', 'completedSteps'],
          properties: {
            guideId: { type: 'string' },
            language: { type: 'string' },
            title: { type: 'string' },
            steps: { type: 'integer' },
            minutes: { type: 'integer' },
            completedSteps: { type: 'integer', description: 'How many of its steps the caller finished' },
            version: { type: 'integer' },
          },
        },
        { type: 'null' },
      ],
    },
  },
} as const; // prettier-ignore

/** The caller's calendar (ADR 193): their entries and, read-only, the stages and visits of their trips. */
export const GetAgendaResSchema = {
  200: {
    type: 'object',
    required: ['today', 'from', 'to', 'items', 'trips', 'entries'],
    properties: {
      today: { type: 'string' },
      from: { type: 'string' },
      to: { type: ['string', 'null'] },
      items: { type: 'array', items: AgendaItemSchema },
      trips: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'name', 'from', 'to'],
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            from: { type: 'string' },
            to: { type: 'string' },
          },
        },
      },
      entries: { type: 'integer' },
    },
  },
  400: Refused,
  401: Refused,
} as const;

/** The caller's agenda calendar link, or null before their agenda is opened. */
export const AgendaCalendarLinkResSchema = {
  200: { type: 'object', required: ['url'], properties: { url: { type: ['string', 'null'] } } },
  401: Refused,
} as const;

/** Things to do are searched around a point: its coordinates, its name, the days and the language. */
export const SearchActivitiesQuerySchema = {
  type: 'object',
  required: ['lat', 'lng'],
  properties: {
    lat: { type: 'string', description: 'A latitude, as a decimal number' },
    lng: { type: 'string', description: 'A longitude, as a decimal number' },
    place: { type: 'string' },
    from: { type: 'string' },
    to: { type: 'string' },
    lang: { type: 'string' },
    again: { type: 'string', description: 'true: what the caller passed is proposed again, outings and places alike' },
    wider: { type: 'string', description: 'true: every circle searched three times as wide' },
  },
} as const;

/** Things to do found around a point, without a trip (ADR 193). */
export const SearchActivitiesResSchema = {
  200: {
    type: 'object',
    required: ['place', 'from', 'to', 'days', 'events', 'sights', 'source'],
    properties: {
      place: {
        type: 'object',
        required: ['name', 'lat', 'lng'],
        properties: { name: { type: ['string', 'null'] }, lat: { type: 'number' }, lng: { type: 'number' } },
      },
      from: { type: 'string' },
      to: { type: 'string' },
      days: { type: 'array', items: { type: 'string' } },
      events: { type: 'array', items: StageEventSchema },
      sights: { type: 'array', items: StageSightSchema },
      source: StageEventsResSchema[200].properties.source,
    },
  },
  400: Refused,
  401: Refused,
  404: Refused,
} as const;

/** One stop of a visit's guide, as it is written (ADR 238): the shape alone; what each value may be is the guide's to decide. */
const GuideStepBody = {
  type: 'object',
  required: ['title', 'history'],
  properties: {
    id: { type: ['string', 'null'], description: 'Its id when revising a step of the guide; none for a new step' },
    title: { type: 'string' },
    history: { type: 'string', description: 'What happened there, checked in the sources the step cites' },
    whatToSee: { type: ['array', 'null'], items: { type: 'string' } },
    whatToKnow: { type: ['array', 'null'], items: { type: 'string' } },
    narration: {
      type: ['string', 'null'],
      description:
        'Written to be heard: short sentences, a paragraph per idea (a pause between), « … » for a longer pause, no markup',
    },
    minutes: { type: ['integer', 'null'] },
    location: {
      anyOf: [
        { type: 'object', required: ['lat', 'lng'], properties: { lat: { type: 'number' }, lng: { type: 'number' } } },
        { type: 'null' },
      ],
    },
    photo: {
      description:
        'A photo of that very place from Wikimedia Commons: its file address, its author and licence, its page',
      anyOf: [
        {
          type: 'object',
          required: ['url', 'credit'],
          properties: {
            url: { type: 'string', description: 'https://upload.wikimedia.org/…' },
            credit: { type: 'string', description: 'Author and licence, as the Commons page says them' },
            page: { type: ['string', 'null'], description: 'Its page on commons.wikimedia.org' },
          },
        },
        { type: 'null' },
      ],
    },
    sourceIds: { type: ['array', 'null'], items: { type: 'string' }, description: 'Ids of the sources it was read in' },
  },
} as const;

const GuideSourceBody = {
  type: 'object',
  required: ['id', 'title', 'url'],
  properties: {
    id: { type: 'string', description: 'The id its steps cite it by: s1, s2…' },
    title: { type: 'string' },
    publisher: { type: ['string', 'null'] },
    url: { type: 'string', description: 'A page actually opened, never made up' },
    type: {
      type: ['string', 'null'],
      description: 'institution, monument, tourism-office, museum, encyclopedia, academic or other',
    },
    accessedAt: { type: ['string', 'null'], description: 'The day it was read, YYYY-MM-DD' },
  },
} as const;

/** A visit's guide, all of it at once (ADR 238). */
export const SaveVisitGuideBodySchema = {
  type: 'object',
  required: ['guide'],
  properties: {
    guide: {
      type: 'object',
      required: ['language', 'title', 'steps', 'sources'],
      properties: {
        language: { type: 'string', description: 'fr, en, fr-FR…' },
        title: { type: 'string' },
        introduction: { type: ['string', 'null'] },
        minutes: { type: ['integer', 'null'], description: 'How long the walk takes' },
        steps: { type: 'array', items: GuideStepBody, description: 'In walking order, 1 to 20' },
        sources: { type: 'array', items: GuideSourceBody, description: 'The pages actually read, 1 to 30' },
      },
    },
    expectedVersion: {
      type: ['integer', 'null'],
      description: 'The version read (0: no guide yet), so that another writer is not overwritten',
    },
  },
} as const;

const GuideStepView = {
  type: 'object',
  required: [
    'id',
    'title',
    'history',
    'whatToSee',
    'whatToKnow',
    'narration',
    'minutes',
    'location',
    'photo',
    'sourceIds',
    'sound',
  ],
  properties: {
    ...GuideStepBody.properties,
    id: { type: 'string' },
    sound: {
      description: "The step told by the server's voice (ADR 240): its MP3 and how long it lasts; null until made",
      anyOf: [
        {
          type: 'object',
          required: ['url', 'seconds'],
          properties: { url: { type: 'string' }, seconds: { type: 'number' } },
        },
        { type: 'null' },
      ],
    },
    whatToSee: { type: 'array', items: { type: 'string' } },
    whatToKnow: { type: 'array', items: { type: 'string' } },
    sourceIds: { type: 'array', items: { type: 'string' } },
  },
} as const;

const GuideSourceView = {
  type: 'object',
  required: ['id', 'title', 'publisher', 'url', 'type', 'accessedAt'],
  properties: { ...GuideSourceBody.properties, type: { type: 'string' } },
} as const;

/** Where the reader is in a guide, theirs alone (ADR 239). */
const GuideProgressView = {
  type: 'object',
  required: ['currentStepId', 'completedStepIds', 'completedSteps', 'startedAt', 'completedAt'],
  properties: {
    currentStepId: { type: ['string', 'null'] },
    completedStepIds: { type: 'array', items: { type: 'string' } },
    completedSteps: { type: 'integer' },
    startedAt: { type: ['string', 'null'] },
    completedAt: { type: ['string', 'null'] },
  },
} as const;

/** How a shared guide is rated by those who took it (ADR 242). */
const GuideRatingView = {
  type: 'object',
  required: ['average', 'count'],
  properties: {
    average: {
      type: ['number', 'null'],
      description: 'The average of their stars, from 1 to 5; none before anyone rated it',
    },
    count: { type: 'integer', description: 'How many rated it' },
  },
} as const;

export const GetVisitGuideResSchema = {
  200: {
    type: 'object',
    required: [
      'id',
      'tripId',
      'visitId',
      'version',
      'language',
      'title',
      'introduction',
      'minutes',
      'steps',
      'voicing',
      'sources',
      'createdBy',
      'createdAt',
      'updatedBy',
      'updatedAt',
      'place',
      'shared',
      'taken',
      'mayShare',
      'author',
      'rating',
      'myStars',
    ],
    properties: {
      id: { type: 'string' },
      // Null for the guide of an entry of the reader's agenda (ADR 243).
      tripId: { type: ['string', 'null'] },
      visitId: { type: 'string' },
      version: { type: 'integer' },
      language: { type: 'string' },
      title: { type: 'string' },
      introduction: { type: ['string', 'null'] },
      minutes: { type: 'integer' },
      steps: { type: 'array', items: GuideStepView },
      voicing: {
        type: 'boolean',
        description:
          "Whether the server's voice still owes one of its steps a sound: a player asks again until it owes none",
      },
      sources: { type: 'array', items: GuideSourceView },
      createdBy: { type: 'string' },
      createdAt: { type: 'string' },
      updatedBy: { type: 'string' },
      updatedAt: { type: 'string' },
      place: {
        anyOf: [PlaceView, { type: 'null' }],
        description: "The visit's place, where a step with no point of its own is shown",
      },
      progress: GuideProgressView,
      shared: {
        type: 'boolean',
        description: 'Whether it is shared with the travellers who keep the same card (share_trip_visit_guide)',
      },
      taken: {
        type: 'boolean',
        description:
          "Whether the visit took it from another trip (take_shared_visit_guide): it follows its author's revisions, and is rated",
      },
      mayShare: {
        type: 'boolean',
        description: 'Whether the reader may share it, or stop sharing it: they wrote it, for a visit kept from a card',
      },
      author: { type: ['string', 'null'], description: "Its author's first name, for a guide the visit took" },
      rating: GuideRatingView,
      myStars: { type: ['integer', 'null'], description: 'The stars the reader gave it, for a guide the visit took' },
    },
  },
  401: Refused,
  403: Refused,
  404: Refused,
} as const;

/** The guides other trips shared of the card a visit was kept from (ADR 242), the best rated first. */
export const GetSharedGuidesResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['guideId', 'language', 'title', 'steps', 'minutes', 'voiced', 'author', 'rating'],
      properties: {
        guideId: { type: 'string', description: 'What take_shared_visit_guide takes' },
        language: { type: 'string' },
        title: { type: 'string' },
        steps: { type: 'integer' },
        minutes: { type: 'integer' },
        voiced: { type: 'boolean', description: "Whether Akoste's own voice tells it" },
        author: { type: ['string', 'null'], description: "Its author's first name" },
        rating: GuideRatingView,
      },
    },
  },
  401: Refused,
  403: Refused,
  404: Refused,
} as const;

/** The shared guide taken (ADR 242). */
export const TakeSharedGuideBodySchema = {
  type: 'object',
  required: ['guideId'],
  properties: { guideId: { type: 'string', description: 'A guide get_shared_visit_guides offered' } },
} as const;

/** The stars given (ADR 242): how many is the domain's to decide. */
export const RateSharedGuideBodySchema = {
  type: 'object',
  required: ['stars'],
  properties: { stars: { type: 'integer', description: 'From 1 to 5' } },
} as const;

/** A step to start at, or none (ADR 239): which steps exist is the guide's to decide. */
export const StartVisitGuideBodySchema = {
  type: 'object',
  properties: { stepId: { type: ['string', 'null'], description: 'The step to start at; none: where they were' } },
} as const;
/** The step finished (ADR 239). */
export const CompleteVisitGuideStepBodySchema = {
  type: 'object',
  required: ['stepId'],
  properties: { stepId: { type: 'string' } },
} as const;

/** The point a walker asks the places around (ADR 245). */
export const GetWalkPlacesQuerySchema = {
  type: 'object',
  required: ['lat', 'lng'],
  properties: {
    lat: { type: 'string', description: 'A latitude, as a decimal number' },
    lng: { type: 'string', description: 'A longitude, as a decimal number' },
    lang: { type: 'string' },
  },
} as const;

/** The places a walk tells around a walker, the nearest first (ADR 245). */
export const GetWalkPlacesResSchema = {
  200: {
    type: 'object',
    required: ['places', 'source'],
    properties: {
      places: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'title', 'kind', 'summary', 'place', 'imageUrl', 'url'],
          properties: {
            id: { type: 'string' },
            title: { type: 'string' },
            kind: { type: 'string' },
            summary: { type: ['string', 'null'] },
            place: {
              type: 'object',
              required: ['name', 'lat', 'lng'],
              properties: { name: { type: 'string' }, lat: { type: 'number' }, lng: { type: 'number' } },
            },
            imageUrl: { type: ['string', 'null'] },
            url: { type: ['string', 'null'] },
          },
        },
      },
      source: {
        type: 'object',
        required: ['name', 'licence', 'url'],
        properties: { name: { type: 'string' }, licence: { type: 'string' }, url: { type: 'string' } },
      },
    },
  },
} as const;
