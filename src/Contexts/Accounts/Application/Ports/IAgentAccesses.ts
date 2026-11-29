import { IResult } from '@Architecture/Domain';

import { AgentAccess } from '@Contexts/Accounts/Domain/AgentAccess/AgentAccess';

/** The delegations as aggregates: loaded and saved whole. A (account, client) pair has one access, standing or revoked. */
export interface IAgentAccesses {
  findById(id: string): Promise<AgentAccess | null>;
  /** The access of this client for this account, revoked or not, or null when the pair never called. */
  findByPair(accountId: string, clientId: string): Promise<AgentAccess | null>;
  save(access: AgentAccess): Promise<IResult<undefined>>;
}
