import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { digestOfBankDetailsProposal } from '@Contexts/Payments/Domain/BankDetails/BankDetailsProposalDigest';
import { BankDetailsProposalView } from '@Contexts/Payments/Domain/BankDetails/BankDetailsReadModels';
import { IBankDetailsProposalQueries } from '@Contexts/Payments/Domain/BankDetails/Ports/IBankDetailsProposalQueries';
import { IBankDetailsQueries } from '@Contexts/Payments/Domain/BankDetails/Ports/IBankDetailsQueries';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';

export type GetBankDetailsProposalQuery = { proposalId: string };

/**
 * A proposal of bank details as the host who made it, or the approval page under their session, reads it (ADR 100): the IBAN and
 * the holder in clear, the details the host has now beside them, where it stands at Port Ouvert's time, and the digest an approval
 * binds to. Another host's proposal, or one that is not there, is not found.
 */
export class GetBankDetailsProposalQueryHandler extends QueryHandler<
  IBankDetailsProposalQueries,
  GetBankDetailsProposalQuery,
  IResult<BankDetailsProposalView>
> {
  constructor(
    queries: IBankDetailsProposalQueries,
    private readonly bankDetails: IBankDetailsQueries,
    private readonly hosts: IHosts,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(
    { proposalId }: GetBankDetailsProposalQuery,
    context: ExecutionContext,
  ): Promise<IResult<BankDetailsProposalView>> {
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return Result.fail(hostId.error);

    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());

    const record = await this.queries.findRecord(proposalId);
    if (!record || record.hostId !== hostId.data.value) {
      return Result.fail(new NotFoundException('Payments', 'Proposal of bank details not found'));
    }

    const now = this.clock();
    const status =
      record.appliedAt !== null ? 'applied' : now.getTime() < Date.parse(record.expiresAt) ? 'proposed' : 'expired';
    return Result.ok({
      id: record.id,
      iban: record.iban,
      holder: record.holder,
      current: await this.bankDetails.findViewByHost(hostId.data.value),
      proposedAt: record.proposedAt,
      expiresAt: record.expiresAt,
      status,
      digest: digestOfBankDetailsProposal({
        proposalId: record.id,
        hostId: record.hostId,
        iban: record.iban,
        holder: record.holder,
      }),
    });
  }
}
