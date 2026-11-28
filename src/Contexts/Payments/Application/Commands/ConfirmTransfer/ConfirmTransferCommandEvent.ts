import { CommandEvent } from '@Architecture/Domain';

/** The host side confirms the money of the booking's direct transfer came: the payment is declared, never verified (feature 73). */
export class ConfirmTransferCommandEvent extends CommandEvent<{ bookingId: string }> {}
