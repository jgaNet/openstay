/** Whether a (account, client) pair may act: never seen, allowed, or stopped by the person (ADR 104). */
export type AgentAccessStanding = 'none' | 'granted' | 'revoked';

/** An agent as the account reads it on its page: which client, with which scopes, since when, when it last acted, and whether it still may. */
export interface AgentAccessView {
  id: string;
  clientId: string;
  clientName: string | null;
  scopes: string[];
  grantedAt: string;
  lastUsedAt: string;
  status: 'granted' | 'revoked';
}
