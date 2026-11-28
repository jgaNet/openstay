/** What waits for OpenStay's people, each as a count at the moment it is read (feature 99). */
export interface DashboardReadModel {
  bookingsToday: number;
  failedPaymentsToday: number;
  heldPayouts: number;
  openReports: number;
  openClaims: number;
  unansweredTickets: number;
}
