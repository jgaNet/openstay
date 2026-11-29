import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for a confirmed booking to be cancelled: by the traveller who made it, or the host of its listing, once only. `approvalId`
 * is the person's approval of this very cancellation (ADR 100), which a channel that requires one sends and the handler uses once.
 */
export class CancelBookingCommandEvent extends CommandEvent<{ bookingId: string; approvalId?: string }> {}
