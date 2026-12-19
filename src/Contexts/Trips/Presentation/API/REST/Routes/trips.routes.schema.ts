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

const VisitBodyProperties = {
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
export const ChangeStageBodySchema = {
  type: 'object',
  properties: { ...StageBodyProperties, bookedElsewhere: BookedElsewhereSchema },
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
export const ChangeVisitBodySchema = { type: 'object', properties: VisitBodyProperties } as const;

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
    addedBy: { type: 'string' },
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
          required: ['accountId', 'name', 'owner', 'joinedAt'],
          properties: {
            accountId: { type: 'string' },
            name: { type: ['string', 'null'] },
            owner: { type: 'boolean' },
            joinedAt: { type: 'string' },
          },
        },
      },
      stages: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'place', 'checkIn', 'checkOut', 'nights', 'addedBy', 'bookedElsewhere', 'booking'],
          properties: {
            id: { type: 'string' },
            place: PlaceView,
            checkIn: { type: 'string' },
            checkOut: { type: 'string' },
            nights: { type: 'integer' },
            addedBy: { type: 'string' },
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
        },
      },
      visits: { type: 'array', items: VisitView },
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
