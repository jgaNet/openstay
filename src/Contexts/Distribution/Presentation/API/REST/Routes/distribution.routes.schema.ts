/**
 * The Distribution API's schemas (ADR 151). A command's body is checked for its shape only: a field missing or of the wrong type answers
 * 400; whether a value is allowed (a property's id, a room type of the establishment, a mapping) is the domain's to refuse, as the
 * operation's ERROR behind the 202, named by the rule (API-BODY-SHAPE).
 */

/** An establishment's or a connection's id, in the path. */
export const IdParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

/** Connects an establishment: the property's id in the channel manager. */
export const ConnectEstablishmentBodySchema = {
  type: 'object',
  required: ['propertyId'],
  properties: { propertyId: { type: 'string' } },
} as const;

const MappingSchema = {
  type: 'object',
  required: ['roomTypeId', 'channelRoomTypeId', 'channelRateId'],
  properties: {
    roomTypeId: { type: 'string' },
    channelRoomTypeId: { type: 'string' },
    channelRateId: { type: 'string' },
  },
} as const;

/** Maps the room types: each room type, the channel manager's room type and the one rate of it followed. Replaces the mapping. */
export const MapRoomTypesBodySchema = {
  type: 'object',
  required: ['mappings'],
  properties: { mappings: { type: 'array', items: MappingSchema } },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { error: { type: 'string' }, message: { type: 'string' } },
} as const;

export const AcceptedResSchema = {
  202: {
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string' } },
    description: 'Accepted: the outcome is followed at GET /v1/operations/{operationId}',
  },
  401: RefusedSchema,
} as const;

/** The result of a connection's command: the connection's id. */
export const IdResultSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

/**
 * The result of connecting an establishment (ADR 162): the connection's id, and the hotel code the host enters in the channel manager
 * for the property, with the time it must be sent by; the connection is pending until the channel manager sends it. Read by the host who
 * connected it only, as any operation's result.
 */
export const ConnectResultSchema = {
  type: 'object',
  required: ['id', 'hotelCode', 'hotelCodeExpiresAt'],
  properties: {
    id: { type: 'string' },
    hotelCode: { type: 'string' },
    hotelCodeExpiresAt: { type: ['string', 'null'] },
  },
} as const;

export const ConnectionSchema = {
  type: 'object',
  required: [
    'id',
    'establishmentId',
    'organisationId',
    'channel',
    'propertyId',
    'status',
    'connectedAt',
    'mappings',
    'hotelCode',
    'hotelCodeExpiresAt',
    'hotelCodeExpired',
  ],
  properties: {
    id: { type: 'string' },
    establishmentId: { type: 'string' },
    organisationId: { type: 'string' },
    channel: { type: 'string' },
    propertyId: { type: 'string' },
    status: { type: 'string', enum: ['pending', 'connected', 'paused', 'disconnected'] },
    connectedAt: { type: 'string' },
    mappings: { type: 'array', items: MappingSchema },
    /** The code to enter in the channel manager (ADR 162), to the owner and the managers; null to a viewer. */
    hotelCode: { type: ['string', 'null'] },
    /** Until when a pending connection's code may be sent; null once proven. */
    hotelCodeExpiresAt: { type: ['string', 'null'] },
    hotelCodeExpired: { type: 'boolean' },
  },
} as const;

export const GetChannelConnectionResSchema = {
  200: ConnectionSchema,
  401: RefusedSchema,
  403: RefusedSchema,
  404: { ...RefusedSchema, description: 'The establishment was never connected' },
} as const;

const ActivityEntrySchema = {
  type: 'object',
  required: ['at', 'kind', 'subject', 'roomTypeId', 'bookingId', 'nights', 'reason'],
  properties: {
    at: { type: 'string' },
    kind: { type: 'string', enum: ['received', 'ignored', 'told', 'notTold'] },
    subject: {
      type: 'string',
      enum: ['availability', 'rates', 'restrictions', 'update', 'reservation', 'change', 'cancellation'],
    },
    roomTypeId: { type: ['string', 'null'] },
    bookingId: { type: ['string', 'null'] },
    nights: { type: 'integer' },
    reason: { type: ['string', 'null'] },
  },
} as const;

const NotToldSchema = {
  type: 'object',
  required: ['bookingId', 'subject', 'reason', 'at'],
  properties: {
    bookingId: { type: 'string' },
    subject: { type: 'string', enum: ['reservation', 'change', 'cancellation'] },
    reason: { type: 'string' },
    at: { type: 'string' },
  },
} as const;

export const ActivitySchema = {
  type: 'object',
  required: ['connectionId', 'establishmentId', 'organisationId', 'entries', 'notTold'],
  properties: {
    connectionId: { type: 'string' },
    establishmentId: { type: 'string' },
    organisationId: { type: 'string' },
    entries: { type: 'array', items: ActivityEntrySchema },
    notTold: { type: 'array', items: NotToldSchema },
  },
} as const;

export const GetChannelActivityResSchema = {
  200: ActivitySchema,
  401: RefusedSchema,
  403: RefusedSchema,
  404: { ...RefusedSchema, description: 'No connection has that id' },
} as const;

/** What the channel manager is answered: that its update was taken (`success`), under the id it gave it (`unique_id`). */
export const ChannelWebhookResSchema = {
  200: {
    type: 'object',
    required: ['success', 'unique_id'],
    properties: { success: { type: 'boolean' }, unique_id: { type: 'string' } },
  },
  400: {
    ...RefusedSchema,
    description: 'Not signed by the channel manager, not an update, or no channel manager configured',
  },
} as const;
