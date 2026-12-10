/** A donation's id, in the path. */
export const DonationParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

/** The body that gives a donation: its amount in cents, and optionally a booking of the donor's, whether it is public and its name. */
export const DonateBodySchema = {
  type: 'object',
  required: ['amount'],
  properties: {
    amount: { type: 'integer' },
    bookingId: { type: ['string', 'null'] },
    public: { type: 'boolean' },
    name: { type: ['string', 'null'] },
  },
} as const;

const DonationProperties = {
  id: { type: 'string' },
  amount: { type: 'integer' },
  bookingId: { type: ['string', 'null'] },
  public: { type: 'boolean' },
  name: { type: ['string', 'null'] },
  status: { type: 'string', enum: ['pending', 'paid', 'failed'] },
  payUrl: { type: ['string', 'null'] },
  fee: { type: 'integer' },
  monthlyDonationId: { type: ['string', 'null'] },
} as const;

const DONATION_REQUIRED = [
  'id',
  'amount',
  'bookingId',
  'public',
  'name',
  'status',
  'payUrl',
  'fee',
  'monthlyDonationId',
] as const;

/** One donation, as its donor reads it. */
export const GetDonationResSchema = {
  200: { type: 'object', required: DONATION_REQUIRED, properties: DonationProperties },
} as const;

/** The donor's donations, the most recent first. */
export const ListDonationsResSchema = {
  200: {
    type: 'array',
    items: { type: 'object', required: DONATION_REQUIRED, properties: DonationProperties },
  },
} as const;

/** The month the donors are read of, as the query asks for it: `month` written YYYY-MM. Shape only; the domain refuses a month that is not one. */
export const GetDonorsQuerySchema = {
  type: 'object',
  required: ['month'],
  properties: { month: { type: 'string' } },
} as const;

/** A month's public donors, the largest first: a name and an amount, nothing else (request 81). */
export const ListDonorsResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['name', 'amount'],
      properties: { name: { type: 'string' }, amount: { type: 'integer' } },
    },
  },
} as const;
