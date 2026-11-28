/** A year to read, as an administrator asks for it: `year`, written YYYY. Shape only; the domain refuses a year that is not four digits. */
export const HostsReportQuerySchema = {
  type: 'object',
  required: ['year'],
  properties: { year: { type: 'string' } },
} as const;

const integer = { type: 'integer' } as const;

/** One row of the yearly report: a host, a country and a currency, and what they earned for the year (feature 94). */
export const HostsReportResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['hostId', 'country', 'currency', 'bookings', 'nights', 'paid', 'fees', 'reportable'],
      properties: {
        hostId: { type: 'string' },
        country: { type: 'string' },
        currency: { type: 'string' },
        bookings: integer,
        nights: integer,
        paid: integer,
        fees: integer,
        reportable: { type: 'boolean' },
      },
    },
  },
} as const;
