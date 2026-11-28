import { CommandEvent } from '@Architecture/Domain';

/** The traveller pays the booking's payment at the provider: a payment is asked for once, and asking again gives the same one. */
export class PayBookingCommandEvent extends CommandEvent<{ bookingId: string }> {}
