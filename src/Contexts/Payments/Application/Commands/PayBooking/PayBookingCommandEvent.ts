import { CommandEvent } from '@Architecture/Domain';

/** The traveller asks to pay a booking: the payment under way is given back, or a new one is started with the provider. */
export class PayBookingCommandEvent extends CommandEvent<{ id: string }> {}
