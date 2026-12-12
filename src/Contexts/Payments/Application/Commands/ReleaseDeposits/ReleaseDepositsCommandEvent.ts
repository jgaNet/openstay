import { CommandEvent } from '@Architecture/Domain';

/** The sweep's word to let go of the deposits whose day has come, and to pay their hosts what a damage took (the event-venues storm). */
export class ReleaseDepositsCommandEvent extends CommandEvent<Record<string, never>> {}
