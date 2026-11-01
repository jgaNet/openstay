import { CommandEvent } from '@Architecture/Domain';

/** The sweep writes down a request nobody decided in time as expired; nobody asks for it by a route. */
export class ExpireBookingRequestCommandEvent extends CommandEvent<{ bookingId: string }> {}
