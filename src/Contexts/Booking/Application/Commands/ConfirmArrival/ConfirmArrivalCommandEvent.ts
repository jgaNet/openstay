import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the arrival of a paid stay to be confirmed: by the traveller who made the booking, from its check-in day on. `approvalId`
 * is the person's approval of this very confirmation (ADR 100), which a channel that requires one sends and the handler uses once.
 */
export class ConfirmArrivalCommandEvent extends CommandEvent<{ bookingId: string; approvalId?: string }> {}
