import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the travellers of the bookings whose payment is close to its deadline to be reminded: the sweep sends it on a timer, by
 * nobody. It names no one, and the time is the handler's, read from Akoste's clock when it runs (the payment-deadline storm).
 */
export class RemindPaymentsCommandEvent extends CommandEvent<Record<string, never>> {}
