import { CommandEvent } from '@Architecture/Domain';

/** The traveller of a booking asks for the deposit the provider could not hold to be held again, on the card now verified (the event-venues storm). */
export class RetryDepositHoldCommandEvent extends CommandEvent<{ bookingId: string }> {}
