import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the next narrations the server's voice owes the guides to be said (ADR 240): the jobs send it on their timer, by nobody,
 * until none is owed. It names no one, and the time is the handler's, read when it runs.
 */
export class VoiceVisitGuidesCommandEvent extends CommandEvent<Record<string, never>> {}
