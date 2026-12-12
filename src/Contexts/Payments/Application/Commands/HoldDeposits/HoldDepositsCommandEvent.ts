import { CommandEvent } from '@Architecture/Domain';

/** The sweep's word to hold the deposits whose day before the event has come (the event-venues storm). Sent by the jobs, as nobody. */
export class HoldDepositsCommandEvent extends CommandEvent<Record<string, never>> {}
