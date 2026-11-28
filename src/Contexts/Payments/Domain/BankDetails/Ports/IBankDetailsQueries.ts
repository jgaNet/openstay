import {
  BankDetailsView,
  PaymentInstructionsSource,
} from '@Contexts/Payments/Domain/BankDetails/BankDetailsReadModels';

/** The bank details as read models. Never an aggregate. */
export interface IBankDetailsQueries {
  /** The host's details, or null while the host has none. */
  findViewByHost(hostId: string): Promise<BankDetailsView | null>;
  /** What the payment instructions of the booking are read from, or null while the booking has no payment. */
  findInstructionsSource(bookingId: string): Promise<PaymentInstructionsSource | null>;
}
