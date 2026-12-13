import { CommandEvent } from '@Architecture/Domain';

/**
 * A host, or a manager of the listing's organisation, declares a booking paid directly, outside Port Ouvert: its payment reads
 * `declared`, never verified, and Booking stops the lapse (ADR 40).
 */
/** `approvalId` is the person's approval of this very declaration (ADR 100), which a channel that requires one sends and the handler uses once. */
export class DeclarePaidDirectlyCommandEvent extends CommandEvent<{ bookingId: string; approvalId?: string }> {}
