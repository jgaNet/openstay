/**
 * The shape only (API-BODY-SHAPE): a name is text, and an organisation an id. Whether the name is one (3 to 40 characters,
 * lower-case letters, digits and hyphens) is the domain's to refuse, as the operation's error InvalidHostPageName.
 */
export const OpenHostPageBodySchema = {
  type: 'object',
  required: ['name'],
  properties: {
    name: { type: 'string', description: 'The name the page is read under, at /h/{name} on the site' },
    organisationId: {
      type: 'string',
      description: 'The organisation whose page it is, when it is not the caller’s own; its owner and managers open it',
    },
  },
} as const;

/** The shape only: the name is text; whether it is one, and free, is the domain's to say. */
export const RenameHostPageBodySchema = {
  type: 'object',
  required: ['name'],
  properties: { name: { type: 'string' } },
} as const;

/** The shape only: the listings are a list of ids, in the order the page shows them. */
export const PickHostPageListingsBodySchema = {
  type: 'object',
  required: ['listingIds'],
  properties: { listingIds: { type: 'array', items: { type: 'string' } } },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

/** A listing's card on a page: what the search's card shows of it, and nothing private. */
/** The result of opening a page: its id. */
export const OpenHostPageResultSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

const HostPageCardSchema = {
  type: 'object',
  required: ['id', 'title', 'city', 'coverPhoto', 'nightlyPrice', 'currency', 'free', 'rating'],
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    city: { type: 'string' },
    coverPhoto: { type: ['string', 'null'], description: 'The address of its first photo; null without one' },
    nightlyPrice: {
      type: 'integer',
      description: 'In the minor unit of its currency; 0 for a listing hosted for free',
    },
    currency: { type: 'string' },
    free: { type: 'boolean' },
    rating: {
      type: ['object', 'null'],
      required: ['overall', 'count'],
      properties: { overall: { type: 'number' }, count: { type: 'integer' } },
    },
  },
} as const;

export const GetHostPageResSchema = {
  200: {
    type: 'object',
    required: ['name', 'ownerName', 'listings'],
    properties: {
      name: { type: 'string' },
      ownerName: {
        type: ['string', 'null'],
        description:
          'An organisation’s name, or the legal name a professional host declared; null while it has none to show',
      },
      listings: {
        type: 'array',
        description: 'The listings the page shows, in the order picked; until its owner picks, their listed ones',
        items: HostPageCardSchema,
      },
    },
  },
  404: RefusedSchema,
} as const;

/** A page as the account who may change it reads it. */
export const MyHostPageSchema = {
  type: 'object',
  required: ['id', 'name', 'owner', 'picked', 'listingIds', 'shownListingIds'],
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    owner: {
      type: 'object',
      required: ['kind', 'id'],
      properties: { kind: { type: 'string', enum: ['account', 'organisation'] }, id: { type: 'string' } },
    },
    picked: { type: 'boolean', description: 'Whether the owner picked the listings yet' },
    listingIds: {
      type: 'array',
      items: { type: 'string' },
      description: 'The listings picked, in order; none until picked',
    },
    shownListingIds: { type: 'array', items: { type: 'string' }, description: 'The listings the page shows now' },
  },
} as const;

export const GetMyHostPagesResSchema = {
  200: {
    type: 'array',
    description: 'The caller’s own page first, then those of the organisations they own or manage',
    items: MyHostPageSchema,
  },
  401: RefusedSchema,
} as const;
