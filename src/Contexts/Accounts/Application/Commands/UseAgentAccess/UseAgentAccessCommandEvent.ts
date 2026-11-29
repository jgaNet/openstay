import { CommandEvent } from '@Architecture/Domain';

/**
 * A client acts for the signed-in account (ADR 104): the transport asks on every call of an agent, and the person may ask by hand.
 * `scopes` are the words of the token's `scope` claim; `clientName` what the channel knows of the client, null otherwise.
 */
export class UseAgentAccessCommandEvent extends CommandEvent<{
  clientId: string;
  clientName: string | null;
  scopes: string[];
}> {}
