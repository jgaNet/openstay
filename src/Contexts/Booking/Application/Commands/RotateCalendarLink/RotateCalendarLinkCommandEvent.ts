import { CommandEvent } from '@Architecture/Domain';

/** Asks for the secret address of a listing's calendar to be replaced: the one it had stops reading the calendar at once. */
export class RotateCalendarLinkCommandEvent extends CommandEvent<{ listingId: string }> {}
