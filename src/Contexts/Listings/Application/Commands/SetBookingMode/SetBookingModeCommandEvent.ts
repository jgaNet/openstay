import { CommandEvent } from '@Architecture/Domain';

/** A host sets the booking mode of one of its listings: `instant` or `request`. */
export class SetBookingModeCommandEvent extends CommandEvent<{ id: string; mode: string }> {}
