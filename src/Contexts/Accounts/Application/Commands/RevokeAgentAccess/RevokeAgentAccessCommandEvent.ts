import { CommandEvent } from '@Architecture/Domain';

/** Asks for one of the caller's agents to be stopped: every call of that client for the account is refused from then on (ADR 104). */
export class RevokeAgentAccessCommandEvent extends CommandEvent<{ accessId: string }> {}
