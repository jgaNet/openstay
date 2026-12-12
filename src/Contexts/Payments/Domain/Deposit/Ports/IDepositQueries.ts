import { DepositView } from '@Contexts/Payments/Domain/Deposit/DepositReadModels';

/** The deposits as their traveller and their host read them (the event-venues storm). */
export interface IDepositQueries {
  /** The deposit of the booking, with its listing, or null when the booking has none. */
  findByBooking(bookingId: string): Promise<(DepositView & { listingId: string; travellerId: string }) | null>;
}
