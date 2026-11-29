import { AgentAccessStanding, AgentAccessView } from '@Contexts/Accounts/Domain/AgentAccess/AgentAccessReadModels';

/**
 * The delegations as read models (ADR 104): what the transport asks on every call to know whether a pair may still act, and what
 * an account reads on its page. Never an aggregate. It lives in the Domain, where the transport may read it (ADR 3).
 */
export interface IAgentAccessQueries {
  /** Whether this client may act for this account: `none` when it never has, `granted`, or `revoked` by the person. */
  standing(accountId: string, clientId: string): Promise<AgentAccessStanding>;
  /** The agents an account has seen act for it, the most recently used first, the revoked ones among them. */
  findViewsOf(accountId: string): Promise<AgentAccessView[]>;
}
