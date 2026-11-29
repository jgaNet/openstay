import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { AgentAccessRevokedEvent } from '@Contexts/Accounts/Domain/AgentAccess/AgentAccessEvents';
import { IAccountLinkQueries } from '@Contexts/Accounts/Domain/AccountLink/Ports/IAccountLinkQueries';
import { IProviderGrants } from '@Contexts/Accounts/Application/Ports/IProviderGrants';

/**
 * The person revoked a client's access: the authorization server is asked to forget the grant the person gave that client, for
 * each identity the account is linked to there (ADR 104, best effort). OpenStay's own fact already refuses the client on every
 * call; a provider that fails changes nothing of it, so a failure is logged and the reaction succeeds all the same.
 */
export class AgentAccessRevokedHandler extends EventHandler<AgentAccessRevokedEvent> {
  constructor(
    private readonly links: IAccountLinkQueries,
    private readonly grants: IProviderGrants,
  ) {
    super();
  }

  async execute(event: AgentAccessRevokedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { accountId, clientId } = event.payload;
    for (const link of await this.links.findViewsOf(accountId)) {
      try {
        await this.grants.revoke(link.issuer, link.subject, clientId);
      } catch (error) {
        context.logger?.warn('The provider did not forget the grant; OpenStay refuses the client all the same', {
          traceId: context.traceId,
          issuer: link.issuer,
          clientId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return Result.ok();
  }
}
