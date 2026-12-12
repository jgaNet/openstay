import { HeldDeposit } from '@Contexts/Support/Domain/Claim/DTOs';

/**
 * The deposit an event venue's booking holds, as Payments says it (the event-venues storm): Support owns the question, Payments' read
 * model answers it. Null when the booking has none.
 */
export interface IHeldDeposits {
  findByBooking(bookingId: string): Promise<HeldDeposit | null>;
}
