import { CommandEvent } from '@Architecture/Domain';

/** The host side keeps the event without the deposit the provider could not hold (the event-venues storm). */
/** `approvalId` is the person's approval of this very waiver (ADR 100), which a channel that requires one sends and the handler uses once. */
export class WaiveDepositCommandEvent extends CommandEvent<{ bookingId: string; approvalId?: string }> {}
