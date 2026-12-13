import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the arrival instructions of the paid stays that arrive tomorrow to fall due: the sweep sends it on a timer, by nobody. It
 * names no one, and the time is the handler's, read from Port Ouvert's clock when it runs.
 */
export class SendArrivalInstructionsCommandEvent extends CommandEvent<Record<string, never>> {}
