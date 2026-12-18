import { CommandEvent } from '@Architecture/Domain';

export interface AttachBookingPayload {
  tripId: string;
  stageId: string;
  bookingId: string;
}

/** The traveller of a booking attaches it to a stage of a trip they are a member of. */
export class AttachBookingCommandEvent extends CommandEvent<AttachBookingPayload> {}
