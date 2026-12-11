import { QueryHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { withCurrentOnboardingLink } from '@Contexts/Payments/Application/PayoutAccount/OnboardingLink';
import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';
import { PayoutAccountView } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountReadModels';
import { IPayoutAccountQueries } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountQueries';

/**
 * A host reads their own payout account, and only a host does: the account of any other caller is refused. A pending account is read
 * with a new onboarding link, the provider's serving once (OnboardingLink).
 */
export class GetPayoutAccountQueryHandler extends QueryHandler<
  IPayoutAccountQueries,
  void,
  IResult<PayoutAccountView>
> {
  constructor(
    queries: IPayoutAccountQueries,
    private readonly hosts: IHosts,
    private readonly provider: IPaymentProvider,
  ) {
    super(queries);
  }

  async execute(_: void, context: ExecutionContext): Promise<IResult<PayoutAccountView>> {
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return hostId;

    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());

    const view = await this.queries.findViewByHost(hostId.data.value);
    if (!view) return Result.fail(new NotFoundException('Payments', 'The host has no payout account yet'));

    const providerAccountId = await this.queries.findProviderAccountByHost(hostId.data.value);
    if (!providerAccountId) return Result.fail(new NotFoundException('Payments', 'The host has no payout account yet'));

    return withCurrentOnboardingLink(view, { providerAccountId, hostId: hostId.data.value }, this.provider);
  }
}
