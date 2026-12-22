import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the approvals whose operation stopped to be recovered (ADR 203): the sweep sends it on a timer, by nobody. It names no one,
 * and the time is the handler's, read when it runs.
 */
export class RecoverStalledApprovalsCommandEvent extends CommandEvent<Record<string, never>> {}
