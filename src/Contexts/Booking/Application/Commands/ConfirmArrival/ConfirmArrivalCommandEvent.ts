import { CommandEvent } from '@Architecture/Domain';

/** Asks for the arrival of a paid stay to be confirmed: by the traveller who made the booking, from its check-in day on. */
export class ConfirmArrivalCommandEvent extends CommandEvent<{ bookingId: string }> {}
