import { CommandEvent } from '@Architecture/Domain';

/**
 * A host, or a manager of the listing's organisation, refunds part of a paid booking: `amount` in cents, with a `reason` (ADR 36).
 * Each refund is asked of the provider, as the refunds a cancellation owes are (ADR 34, ADR 35).
 */
export class RefundBookingCommandEvent extends CommandEvent<{
  bookingId: string;
  amount: number;
  reason: string;
  /** The person's approval of this very refund (ADR 100), which a channel that requires one sends and the handler uses once. */
  approvalId?: string;
}> {}
