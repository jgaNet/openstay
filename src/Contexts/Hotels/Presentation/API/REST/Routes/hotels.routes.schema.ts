/**
 * The Hotels API's schemas (the hotels storm). A command's body is checked for its shape only: a field missing or of the wrong type
 * answers 400; whether a value is allowed (a length, a range, a count, a country, a currency, a time of day, a pair of days) is the
 * domain's to refuse, as the operation's ERROR behind the 202, named by the rule (API-BODY-SHAPE). A query string is text.
 */

/** An establishment's id, in the path. */
export const EstablishmentParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

/** An establishment's id and one of its room types', in the path. */
export const RoomTypeParamsSchema = {
  type: 'object',
  required: ['id', 'type'],
  properties: { id: { type: 'string' }, type: { type: 'string' } },
} as const;

/** An establishment's id, one of its room types' and one of its units', in the path. */
export const UnitParamsSchema = {
  type: 'object',
  required: ['id', 'type', 'unit'],
  properties: { id: { type: 'string' }, type: { type: 'string' }, unit: { type: 'string' } },
} as const;

/** A room type's id alone, in the path of an allotment. */
export const AllottedTypeParamsSchema = {
  type: 'object',
  required: ['type'],
  properties: { type: { type: 'string' } },
} as const;

/** An allotment's id, in the path. */
export const AllotmentParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

const ReceptionHoursSchema = {
  type: ['object', 'null'],
  required: ['from', 'to'],
  properties: { from: { type: 'string' }, to: { type: 'string' } },
} as const;

/** Opens an establishment: its organisation, what it says of itself, and where it is; the currency is the euro when left out. */
export const OpenEstablishmentBodySchema = {
  type: 'object',
  required: ['organisationId', 'name', 'description', 'address', 'city', 'country'],
  properties: {
    organisationId: { type: 'string' },
    name: { type: 'string' },
    description: { type: 'string' },
    address: { type: 'string' },
    city: { type: 'string' },
    country: { type: 'string' },
    currency: { type: 'string' },
    receptionHours: ReceptionHoursSchema,
    language: {
      type: 'string',
      description: 'The language the description is written in, a tag such as fr or en-GB (ADR 126).',
    },
  },
} as const;

/** Describes an establishment again: its name, description, address and reception hours (none when left out or null). */
export const DescribeEstablishmentBodySchema = {
  type: 'object',
  required: ['name', 'description', 'address'],
  properties: {
    name: { type: 'string' },
    description: { type: 'string' },
    address: { type: 'string' },
    receptionHours: ReceptionHoursSchema,
  },
} as const;

/** Places an establishment on the map: its latitude and longitude, in degrees (whether each is in range is the domain's to refuse). */
export const LocateEstablishmentBodySchema = {
  type: 'object',
  required: ['latitude', 'longitude'],
  properties: { latitude: { type: 'number' }, longitude: { type: 'number' } },
} as const;

/** Adds a room type: what it is, how many it takes, and the nightly price of each unit. */
export const AddRoomTypeBodySchema = {
  type: 'object',
  required: ['name', 'description', 'capacity', 'nightlyPrice'],
  properties: {
    name: { type: 'string' },
    description: { type: 'string' },
    capacity: { type: 'number' },
    nightlyPrice: { type: 'number' },
    language: {
      type: 'string',
      description:
        'The language the name and description are written in, a tag such as fr or en-GB; each unit takes it. Left out, the adding account’s.',
    },
  },
} as const;

/** Describes a room type again: its name, description and capacity. */
export const DescribeRoomTypeBodySchema = {
  type: 'object',
  required: ['name', 'description', 'capacity'],
  properties: { name: { type: 'string' }, description: { type: 'string' }, capacity: { type: 'number' } },
} as const;

/** Sets a room type's nightly price. */
export const SetRoomTypePriceBodySchema = {
  type: 'object',
  required: ['nightlyPrice'],
  properties: { nightlyPrice: { type: 'number' } },
} as const;

/** Adds units in a batch: how many. */
export const AddUnitsBodySchema = {
  type: 'object',
  required: ['count'],
  properties: { count: { type: 'number' } },
} as const;

/** Attaches a listing the organisation has as a unit. */
export const AttachUnitBodySchema = {
  type: 'object',
  required: ['listingId'],
  properties: { listingId: { type: 'string' } },
} as const;

/** Blocks units in a batch: how many, from a day up to the day after the last night. */
export const BlockUnitsBodySchema = {
  type: 'object',
  required: ['count', 'from', 'to'],
  properties: { count: { type: 'number' }, from: { type: 'string' }, to: { type: 'string' } },
} as const;

/** Allots rooms of a type to a stay: how many rooms, the nights, and the whole party. */
export const AllotRoomsBodySchema = {
  type: 'object',
  required: ['rooms', 'from', 'to', 'guests'],
  properties: {
    rooms: { type: 'number' },
    from: { type: 'string' },
    to: { type: 'string' },
    guests: { type: 'number' },
  },
} as const;

/** What a command answered later is answered: the operation to follow. */
export const AcceptedResSchema = {
  202: { type: 'object', required: ['operationId'], properties: { operationId: { type: 'string' } } },
} as const;

/**
 * The search's query string: a city, an area of the map (its four edges, south, west, north and east, in degrees), or both; the nights
 * (from, to) and the guests one unit takes, each text. Which searches make sense is the domain's to refuse, by name.
 */
export const SearchRoomTypesQuerySchema = {
  type: 'object',
  properties: {
    city: { type: 'string' },
    south: { type: 'string' },
    west: { type: 'string' },
    north: { type: 'string' },
    east: { type: 'string' },
    from: { type: 'string' },
    to: { type: 'string' },
    guests: { type: 'string' },
  },
} as const;

/** The occupancy's query string: the nights, from a day up to the day after the last. */
export const OccupancyQuerySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: { from: { type: 'string' }, to: { type: 'string' } },
} as const;

/** A point of the map, in degrees, or null while the establishment is not placed. */
const LocationSchema = {
  type: ['object', 'null'],
  required: ['latitude', 'longitude'],
  properties: { latitude: { type: 'number' }, longitude: { type: 'number' } },
} as const;

/** The language a text is answered in: the reader's best match (ADR 126); null when its own is not known. */
const LanguageSchema = { type: ['string', 'null'] } as const;

/** A room type's name and description in another language. */
const RoomTypeTranslationsSchema = {
  type: 'array',
  items: {
    type: 'object',
    required: ['language', 'name', 'description'],
    properties: { language: { type: 'string' }, name: { type: 'string' }, description: { type: 'string' } },
  },
} as const;

/** An establishment's description in another language. */
const EstablishmentTranslationsSchema = {
  type: 'array',
  items: {
    type: 'object',
    required: ['language', 'description'],
    properties: { language: { type: 'string' }, description: { type: 'string' } },
  },
} as const;

const RoomTypeSearchProperties = {
  id: { type: 'string' },
  establishmentId: { type: 'string' },
  establishmentName: { type: 'string' },
  city: { type: 'string' },
  country: { type: 'string' },
  location: LocationSchema,
  name: { type: 'string' },
  description: { type: 'string' },
  capacity: { type: 'integer' },
  nightlyPrice: { type: 'integer' },
  currency: { type: 'string' },
  freeUnits: { type: 'integer' },
  coverPhotoUrl: { type: ['string', 'null'] },
  language: LanguageSchema,
} as const;

/** The room types a search finds, in the stated order. */
export const SearchRoomTypesResSchema = {
  200: {
    type: 'array',
    items: { type: 'object', required: Object.keys(RoomTypeSearchProperties), properties: RoomTypeSearchProperties },
  },
} as const;

const RoomTypeSummaryProperties = {
  id: { type: 'string' },
  name: { type: 'string' },
  description: { type: 'string' },
  capacity: { type: 'integer' },
  nightlyPrice: { type: 'integer' },
  currency: { type: 'string' },
  units: { type: 'integer' },
  language: LanguageSchema,
  translations: RoomTypeTranslationsSchema,
} as const;

const EstablishmentProperties = {
  id: { type: 'string' },
  organisationId: { type: 'string' },
  name: { type: 'string' },
  description: { type: 'string' },
  address: { type: 'string' },
  receptionHours: {
    type: ['object', 'null'],
    required: ['from', 'to'],
    properties: { from: { type: 'string' }, to: { type: 'string' } },
  },
  city: { type: 'string' },
  country: { type: 'string' },
  currency: { type: 'string' },
  location: LocationSchema,
  status: { type: 'string', enum: ['draft', 'published'] },
  roomTypes: {
    type: 'array',
    items: { type: 'object', required: Object.keys(RoomTypeSummaryProperties), properties: RoomTypeSummaryProperties },
  },
  language: LanguageSchema,
  translations: EstablishmentTranslationsSchema,
} as const;

const EstablishmentSchema = {
  type: 'object',
  required: Object.keys(EstablishmentProperties),
  properties: EstablishmentProperties,
} as const;

/** One establishment, with its room types in the order they were added. */
export const GetEstablishmentResSchema = { 200: EstablishmentSchema } as const;

/** The establishments of the caller's organisations, the most recently opened first. */
export const GetMyEstablishmentsResSchema = { 200: { type: 'array', items: EstablishmentSchema } } as const;

const RoomTypeProperties = {
  id: { type: 'string' },
  establishmentId: { type: 'string' },
  establishmentName: { type: 'string' },
  city: { type: 'string' },
  country: { type: 'string' },
  location: LocationSchema,
  name: { type: 'string' },
  description: { type: 'string' },
  capacity: { type: 'integer' },
  nightlyPrice: { type: 'integer' },
  currency: { type: 'string' },
  unitIds: { type: 'array', items: { type: 'string' } },
  language: LanguageSchema,
  translations: RoomTypeTranslationsSchema,
} as const;

/** One room type, with the listing ids of its units, which a traveller quotes. */
export const GetRoomTypeResSchema = {
  200: { type: 'object', required: Object.keys(RoomTypeProperties), properties: RoomTypeProperties },
} as const;

const NightOccupancyProperties = {
  date: { type: 'string' },
  units: { type: 'integer' },
  free: { type: 'integer' },
  booked: { type: 'integer' },
  blocked: { type: 'integer' },
} as const;

/** A room type's occupancy, night by night. */
export const GetOccupancyResSchema = {
  200: {
    type: 'array',
    items: { type: 'object', required: Object.keys(NightOccupancyProperties), properties: NightOccupancyProperties },
  },
} as const;

const AllotmentProperties = {
  id: { type: 'string' },
  roomTypeId: { type: 'string' },
  establishmentId: { type: 'string' },
  unitIds: { type: 'array', items: { type: 'string' } },
  from: { type: 'string' },
  to: { type: 'string' },
  guests: { type: 'integer' },
  allottedAt: { type: 'string' },
} as const;

/** An allotment, as the account that asked for it reads it. */
export const GetAllotmentResSchema = {
  200: { type: 'object', required: Object.keys(AllotmentProperties), properties: AllotmentProperties },
} as const;

/** The result of a command that answers the id of what it made or changed, as `GET /operations/{id}` answers it. */
export const IdResultSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

/** The result of AddUnits: the new units' listing ids, in their order. */
export const AddUnitsResultSchema = {
  type: 'object',
  required: ['unitIds'],
  properties: { unitIds: { type: 'array', items: { type: 'string' } } },
} as const;

/** The result of BlockUnits: the units chosen and blocked, and the nights. */
export const BlockUnitsResultSchema = {
  type: 'object',
  required: ['unitIds', 'from', 'to'],
  properties: {
    unitIds: { type: 'array', items: { type: 'string' } },
    from: { type: 'string' },
    to: { type: 'string' },
  },
} as const;

/** The result of AllotRooms: the allotment's id and the units named, one per room, to quote and hold under it. */
export const AllotRoomsResultSchema = {
  type: 'object',
  required: ['id', 'unitIds'],
  properties: { id: { type: 'string' }, unitIds: { type: 'array', items: { type: 'string' } } },
} as const;

/** A room type and a language its name and description are written in, a tag (`fr`, `en-GB`), checked by the domain. */
export const RoomTypeLanguageParamsSchema = {
  type: 'object',
  required: ['id', 'type', 'language'],
  properties: { id: { type: 'string' }, type: { type: 'string' }, language: { type: 'string' } },
} as const;

/** An establishment and a language its description is written in, a tag, checked by the domain. */
export const EstablishmentLanguageParamsSchema = {
  type: 'object',
  required: ['id', 'language'],
  properties: { id: { type: 'string' }, language: { type: 'string' } },
} as const;

/** A room type's name and description in a language (ADR 126). */
export const TranslateRoomTypeBodySchema = {
  type: 'object',
  required: ['name', 'description'],
  properties: { name: { type: 'string' }, description: { type: 'string' } },
} as const;

/** An establishment's description in a language (ADR 126). */
export const TranslateEstablishmentBodySchema = {
  type: 'object',
  required: ['description'],
  properties: { description: { type: 'string' } },
} as const;

/** Every establishment the search of room types can show, as the index answers it (ADR 136). */
export const EstablishmentIndexResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['id', 'name', 'city', 'country', 'roomTypeIds'],
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        city: { type: 'string' },
        country: { type: 'string' },
        roomTypeIds: { type: 'array', items: { type: 'string' } },
      },
    },
  },
} as const;
