import { DelegatedClaims, IDelegatedTokens } from '@Contexts/Accounts/Application/Ports/IDelegatedTokens';

/** No authorization server is configured (no AUTH0_DOMAIN and MCP_RESOURCE): no delegated token proves anything, and linking refuses every subject. */
export class NoDelegatedTokens implements IDelegatedTokens {
  async verify(): Promise<DelegatedClaims | null> {
    return null;
  }
}
