import { CommandEvent } from '@Architecture/Domain';

/** Asks for the caller's acting session to end before its hour is over (ADR 125). */
export class EndActingAsCommandEvent extends CommandEvent<{ sessionId: string }> {}
