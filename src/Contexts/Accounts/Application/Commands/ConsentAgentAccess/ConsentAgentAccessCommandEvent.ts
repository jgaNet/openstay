import { CommandEvent } from '@Architecture/Domain';

/**
 * The signed-in person consents to a client on Port Ouvert's consent page (ADR 137, ADR 138): the delegation is made, noted, or,
 * when the person had revoked it, granted anew. `scopes` are the words the client asked for; `clientName` what its metadata
 * document gives, null otherwise.
 */
export class ConsentAgentAccessCommandEvent extends CommandEvent<{
  clientId: string;
  clientName: string | null;
  scopes: string[];
}> {}
