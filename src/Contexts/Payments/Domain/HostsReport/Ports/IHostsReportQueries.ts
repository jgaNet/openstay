import { PaidPaymentLine } from '@Contexts/Payments/Domain/HostsReport/HostsReport';

/**
 * The read side of the yearly report on hosts (feature 94): the payments the provider made, each with what was refunded of it and the
 * provider's fee. Declared or unpaid payments are not among them; the stays that count are asked of Booking.
 */
export interface IHostsReportQueries {
  paidPayments(): Promise<PaidPaymentLine[]>;
}
