import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { payoutAccountKey } from '@Contexts/Payments/Application/PayoutAccount/OnboardingLink';
import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';
import { PayoutSessionView } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountReadModels';
import { IPayoutAccountQueries } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountQueries';

/**
 * The session in which a host completes and manages their payout account in the site's Payouts page (the payouts-page storm, ADR 148):
 * the provider's embedded components where it has them, its onboarding link otherwise. It is asked of the provider at each read and
 * kept nowhere; what the host changes there, the provider says by its webhook. A host only, for their own account, once it is opened.
 */
export class GetPayoutSessionQueryHandler extends QueryHandler<
  IPayoutAccountQueries,
  void,
  IResult<PayoutSessionView>
> {
  constructor(
    queries: IPayoutAccountQueries,
    private readonly hosts: IHosts,
    private readonly provider: IPaymentProvider,
  ) {
    super(queries);
  }

  async execute(_: void, context: ExecutionContext): Promise<IResult<PayoutSessionView>> {
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return hostId;

    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());

    const account = await this.queries.findProviderAccountByHost(hostId.data.value);
    if (!account) return Result.fail(new NotFoundException('Payments', 'The host has no payout account yet'));

    const session = await this.provider.payoutSession({
      account,
      reference: hostId.data.value,
      idempotencyKey: payoutAccountKey(hostId.data.value),
    });
    if (session.isFailure()) return Result.fail(session.error);
    return Result.ok(session.data);
  }
}
