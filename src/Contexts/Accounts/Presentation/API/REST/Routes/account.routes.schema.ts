// The shapes of the bodies, by type and by required fields only: whether a value is allowed (an
// email, a length, a role) is the domain's to refuse, with its own name, not the schema's.

export const SignUpBodySchema = {
  type: 'object',
  required: ['email', 'password', 'roles'],
  properties: {
    email: { type: 'string' },
    password: { type: 'string' },
    roles: { type: 'array', items: { type: 'string' } },
  },
};

export const SignInBodySchema = {
  type: 'object',
  required: ['email', 'password'],
  properties: {
    email: { type: 'string' },
    password: { type: 'string' },
  },
};

export const IdResSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
};

export const TokenResSchema = {
  type: 'object',
  required: ['token'],
  properties: { token: { type: 'string' } },
};

export const AccountResSchema = {
  type: 'object',
  required: ['id', 'email', 'roles'],
  properties: {
    id: { type: 'string' },
    email: { type: 'string' },
    roles: { type: 'array', items: { type: 'string' } },
  },
};

const lineSchema = {
  type: 'object',
  required: ['label', 'for', 'amount'],
  properties: {
    label: { type: 'string' },
    for: { type: 'string' },
    amount: { type: 'number' },
  },
};

const houseRulesSchema = {
  type: 'object',
  required: ['pets', 'smoking', 'events', 'checkInFrom', 'checkOutBefore'],
  properties: {
    pets: { type: 'boolean' },
    smoking: { type: 'boolean' },
    events: { type: 'boolean' },
    checkInFrom: { type: 'string' },
    checkOutBefore: { type: 'string' },
  },
};

/** The traveller export: everything OpenStay holds about the signed-in account, and nothing about anyone else. */
export const TravellerExportResSchema = {
  type: 'object',
  required: ['account', 'bookings', 'quotes', 'holds', 'favourites', 'receipts'],
  properties: {
    account: AccountResSchema,
    bookings: {
      type: 'array',
      items: {
        type: 'object',
        required: [
          'id',
          'listingId',
          'checkIn',
          'checkOut',
          'guests',
          'total',
          'status',
          'cancellationPolicy',
          'history',
          'conditions',
        ],
        properties: {
          id: { type: 'string' },
          listingId: { type: 'string' },
          checkIn: { type: 'string' },
          checkOut: { type: 'string' },
          guests: { type: 'number' },
          total: { type: 'number' },
          status: { type: 'string' },
          cancellationPolicy: { type: 'string' },
          history: {
            type: 'array',
            items: {
              type: 'object',
              required: ['status', 'by', 'at'],
              properties: {
                status: { type: 'string' },
                by: { type: ['string', 'null'] },
                at: { type: 'string' },
              },
            },
          },
          conditions: {
            type: 'array',
            items: {
              type: 'object',
              required: ['version', 'since', 'by', 'checkIn', 'checkOut', 'guests', 'total', 'cancellationPolicy'],
              properties: {
                version: { type: 'number' },
                since: { type: 'string' },
                by: { type: 'string' },
                checkIn: { type: 'string' },
                checkOut: { type: 'string' },
                guests: { type: 'number' },
                total: { type: 'number' },
                cancellationPolicy: { type: 'string' },
                lines: { type: 'array', items: lineSchema },
                houseRules: houseRulesSchema,
              },
            },
          },
        },
      },
    },
    quotes: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'listingId', 'checkIn', 'checkOut', 'guests', 'total', 'validUntil', 'valid'],
        properties: {
          id: { type: 'string' },
          listingId: { type: 'string' },
          checkIn: { type: 'string' },
          checkOut: { type: 'string' },
          guests: { type: 'number' },
          total: { type: 'number' },
          validUntil: { type: 'string' },
          valid: { type: 'boolean' },
        },
      },
    },
    holds: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'listingId', 'checkIn', 'checkOut', 'guests', 'expiresAt'],
        properties: {
          id: { type: 'string' },
          listingId: { type: 'string' },
          checkIn: { type: 'string' },
          checkOut: { type: 'string' },
          guests: { type: 'number' },
          expiresAt: { type: 'string' },
        },
      },
    },
    favourites: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'title', 'city', 'nightlyPrice', 'status'],
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          city: { type: 'string' },
          nightlyPrice: { type: 'number' },
          status: { type: 'string' },
        },
      },
    },
    receipts: {
      type: 'array',
      items: {
        type: 'object',
        required: ['number', 'kind', 'bookingId', 'amount', 'at'],
        properties: {
          number: { type: 'number' },
          kind: { type: 'string', enum: ['payment', 'refund'] },
          bookingId: { type: 'string' },
          amount: { type: 'number' },
          at: { type: 'string' },
        },
      },
    },
  },
};
