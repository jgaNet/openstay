import { CommandEvent } from '@Architecture/Domain';

/** Asks for the caller's acting session to end before its hour is over (ADR 124). */
export class EndActingAsCommandEvent extends CommandEvent<{ sessionId: string }> {}
