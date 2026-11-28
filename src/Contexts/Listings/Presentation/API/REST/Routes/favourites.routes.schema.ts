/**
 * A saved listing as the favourites read it: what the listing says now, in whatever state it is. The shape only;
 * the state is the listing's own.
 */
const FavouriteSchema = {
  type: 'object',
  required: ['id', 'title', 'city', 'nightlyPrice', 'currency', 'status'],
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    city: { type: 'string' },
    nightlyPrice: { type: 'number' },
    currency: { type: 'string' },
    status: { type: 'string' },
  },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

export const GetFavouritesResSchema = {
  200: { type: 'array', items: FavouriteSchema },
  401: RefusedSchema,
  403: RefusedSchema,
} as const;
