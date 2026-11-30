import { CommandEvent } from '@Architecture/Domain';

/**
 * The traveller pays the booking's payment at the provider: a payment is asked for once, and asking again gives the same one. A
 * channel that requires the person's approval (ADR 100, ADR 112) sends the approval's id; the web sends none.
 */
export class PayBookingCommandEvent extends CommandEvent<{ bookingId: string; approvalId?: string }> {}
