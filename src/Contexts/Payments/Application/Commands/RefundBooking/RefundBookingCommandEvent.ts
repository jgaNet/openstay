import { CommandEvent } from '@Architecture/Domain';

/**
 * A signed-in host, or a manager of the listing's organisation, refunds part of a paid booking (ADR 36): an amount of at least one cent,
 * and a reason of 1 to 200 characters. The refund is owed, and OpenStay asks the provider for it. Anyone else is told there is no
 * payment for the booking, or that they may not refund it.
 */
export class RefundBookingCommandEvent extends CommandEvent<{ bookingId: string; amount: number; reason: string }> {}
