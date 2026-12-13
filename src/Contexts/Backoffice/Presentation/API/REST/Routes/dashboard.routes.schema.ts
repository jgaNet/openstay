/** The counts of what waits for Port Ouvert's people, each a number. */
export const GetDashboardResSchema = {
  200: {
    type: 'object',
    required: ['bookingsToday', 'failedPaymentsToday', 'heldPayouts', 'openReports', 'openClaims', 'unansweredTickets'],
    properties: {
      bookingsToday: { type: 'integer' },
      failedPaymentsToday: { type: 'integer' },
      heldPayouts: { type: 'integer' },
      openReports: { type: 'integer' },
      openClaims: { type: 'integer' },
      unansweredTickets: { type: 'integer' },
    },
  },
} as const;
