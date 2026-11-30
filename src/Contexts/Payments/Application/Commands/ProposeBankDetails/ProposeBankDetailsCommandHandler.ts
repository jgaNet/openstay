import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { BankDetailsProposal } from '@Contexts/Payments/Domain/BankDetails/BankDetailsProposal';
import { IBankDetailsProposalRepository } from '@Contexts/Payments/Domain/BankDetails/Ports/IBankDetailsProposalRepository';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';

import { ProposeBankDetailsCommandEvent } from './ProposeBankDetailsCommandEvent';

/**
 * Stores the intention of setting the signed-in host's bank details (ADR 100): a proposal the approval page reads in clear and the
 * handler of ApplyBankDetailsProposal sets the details from. Only a host proposes; an IBAN or a holder the details would refuse is
 * refused here, by the same name, so that nothing is kept that could not be set. The answer is the proposal's id.
 */
export class ProposeBankDetailsCommandHandler extends CommandHandler<ProposeBankDetailsCommandEvent> {
  constructor(
    private readonly proposals: IBankDetailsProposalRepository,
    private readonly hosts: IHosts,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ProposeBankDetailsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return hostId;

    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());

    const proposal = BankDetailsProposal.propose(
      { hostId: hostId.data.value, iban: payload.iban, holder: payload.holder },
      this.clock(),
    );
    if (proposal.isFailure()) return proposal;

    const saved = await this.proposals.save(proposal.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(proposal.data, context);
    return Result.ok({ id: proposal.data.toSnapshot().id });
  }
}
