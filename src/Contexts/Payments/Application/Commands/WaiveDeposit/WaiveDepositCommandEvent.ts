import { CommandEvent } from '@Architecture/Domain';

/** The host side keeps the event without the deposit the provider could not hold (the event-venues storm). */
export class WaiveDepositCommandEvent extends CommandEvent<{ bookingId: string }> {}
