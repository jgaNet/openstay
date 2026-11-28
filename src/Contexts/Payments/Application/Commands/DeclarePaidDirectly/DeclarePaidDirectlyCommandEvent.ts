import { CommandEvent } from '@Architecture/Domain';

/**
 * A host, or a manager of the listing's organisation, declares a booking paid directly, outside OpenStay: its payment reads
 * `declared`, never verified, and Booking stops the lapse (ADR 40).
 */
export class DeclarePaidDirectlyCommandEvent extends CommandEvent<{ bookingId: string }> {}
