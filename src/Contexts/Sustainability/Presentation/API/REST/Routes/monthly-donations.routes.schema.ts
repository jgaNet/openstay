/** A monthly donation's id, in the path. */
export const MonthlyDonationParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

/** The body that pledges a monthly donation: its amount in cents, and optionally whether it is public and its name. Shape only. */
export const PledgeMonthlyDonationBodySchema = {
  type: 'object',
  required: ['amount'],
  properties: {
    amount: { type: 'integer' },
    public: { type: 'boolean' },
    name: { type: ['string', 'null'] },
  },
} as const;

/** The body that changes a monthly donation's amount, in cents. Shape only: the pledge refuses an amount that is not one. */
export const ChangeMonthlyDonationAmountBodySchema = {
  type: 'object',
  required: ['amount'],
  properties: { amount: { type: 'integer' } },
} as const;

const MonthlyDonationProperties = {
  id: { type: 'string' },
  amount: { type: 'integer' },
  public: { type: 'boolean' },
  name: { type: ['string', 'null'] },
  status: { type: 'string', enum: ['pending', 'active', 'stopped', 'lapsed', 'abandoned'] },
  payUrl: { type: ['string', 'null'] },
  monthsPaid: { type: 'integer' },
  createdAt: { type: 'string' },
  endedAt: { type: ['string', 'null'] },
} as const;

const MONTHLY_DONATION_REQUIRED = [
  'id',
  'amount',
  'public',
  'name',
  'status',
  'payUrl',
  'monthsPaid',
  'createdAt',
  'endedAt',
] as const;

/** One monthly donation, as its donor reads it. */
export const GetMonthlyDonationResSchema = {
  200: { type: 'object', required: MONTHLY_DONATION_REQUIRED, properties: MonthlyDonationProperties },
} as const;

/** The donor's monthly donations, the most recently pledged first. */
export const ListMonthlyDonationsResSchema = {
  200: {
    type: 'array',
    items: { type: 'object', required: MONTHLY_DONATION_REQUIRED, properties: MonthlyDonationProperties },
  },
} as const;
