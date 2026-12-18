import { CommandEvent } from '@Architecture/Domain';
export interface RenewTripCalendarLinkPayload {
  tripId: string;
}

/** A member renews their own calendar link of a trip; the old one answers no more. */
export class RenewTripCalendarLinkCommandEvent extends CommandEvent<RenewTripCalendarLinkPayload> {}
