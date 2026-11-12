import { CommandEvent } from '@Architecture/Domain';

/** The host side contests the booking's direct transfer, with a reason: the payment is due again (feature 73). */
export class ContestTransferCommandEvent extends CommandEvent<{ bookingId: string; reason: string }> {}
