import { CommandEvent } from '@Architecture/Domain';

/** The host side confirms the money of the booking's direct transfer came: the payment is declared, never verified (feature 73). */
/** `approvalId` is the person's approval of this very confirmation (ADR 100), which a channel that requires one sends and the handler uses once. */
export class ConfirmTransferCommandEvent extends CommandEvent<{ bookingId: string; approvalId?: string }> {}
