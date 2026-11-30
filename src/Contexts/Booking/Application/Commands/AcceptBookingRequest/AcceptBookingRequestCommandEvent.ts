import { CommandEvent } from '@Architecture/Domain';

/** Asks for a request waiting for its host to be accepted: the host of its listing, while it has not expired. */
/** `approvalId` is the person's approval of this very acceptance (ADR 100), which a channel that requires one sends and the handler uses once. */
export class AcceptBookingRequestCommandEvent extends CommandEvent<{ bookingId: string; approvalId?: string }> {}
