import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { AgentAccessRevokedEvent } from '@Contexts/Accounts/Domain/AgentAccess/AgentAccessEvents';
import { IAccountLinkQueries } from '@Contexts/Accounts/Domain/AccountLink/Ports/IAccountLinkQueries';
import { IProviderGrants } from '@Contexts/Accounts/Application/Ports/IProviderGrants';

/**
 * The person revoked a client's access: the authorization server is asked to forget the grant the person gave that client, for
 * each identity the account is linked to there (ADR 104, best effort), and Port Ouvert's own authorization server, where the account
 * is known by its id, to drop the grant and the refresh tokens it holds (ADR 137). Port Ouvert's own fact already refuses the client on every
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
    const forget = async (issuer: string, work: () => Promise<void>) => {
      try {
        await work();
      } catch (error) {
        context.logger?.warn('The provider did not forget the grant; Port Ouvert refuses the client all the same', {
          traceId: context.traceId,
          issuer,
          clientId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    };
    for (const link of await this.links.findViewsOf(accountId)) {
      await forget(link.issuer, () => this.grants.revoke(link.issuer, link.subject, clientId));
    }
    // Port Ouvert's own authorization server knows the account by its id, with no link (ADR 137).
    if (this.grants.forgetAccount) {
      await forget('openstay', () => this.grants.forgetAccount!(accountId, clientId));
    }
    return Result.ok();
  }
}
