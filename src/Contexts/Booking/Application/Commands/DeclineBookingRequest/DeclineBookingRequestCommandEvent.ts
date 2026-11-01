import { CommandEvent } from '@Architecture/Domain';

/** The listing's host declines a request still waiting: its nights are free again. */
export class DeclineBookingRequestCommandEvent extends CommandEvent<{ bookingId: string }> {}
