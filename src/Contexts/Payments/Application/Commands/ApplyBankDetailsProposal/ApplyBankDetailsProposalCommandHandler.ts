import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { IApprovals } from '@Contexts/Payments/Application/Ports/IApprovals';
import { settleApproval } from '@SharedKernel/Application/Approvals';
import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { IPasswordConfirmations } from '@Contexts/Payments/Application/Ports/IPasswordConfirmations';
import { WrongPassword } from '@Contexts/Payments/Domain/BankDetails/BankDetailsExceptions';
import { BankDetails } from '@Contexts/Payments/Domain/BankDetails/BankDetails';
import { digestOfBankDetailsProposal } from '@Contexts/Payments/Domain/BankDetails/BankDetailsProposalDigest';
import { BankDetailsView, toBankDetailsView } from '@Contexts/Payments/Domain/BankDetails/BankDetailsReadModels';
import { IBankDetailsProposalRepository } from '@Contexts/Payments/Domain/BankDetails/Ports/IBankDetailsProposalRepository';
import { IBankDetailsRepository } from '@Contexts/Payments/Domain/BankDetails/Ports/IBankDetailsRepository';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';

import { ApplyBankDetailsProposalCommandEvent } from './ApplyBankDetailsProposalCommandEvent';

/**
 * Sets the signed-in host's bank details from a proposal they made (ADR 100): the proposal is marked applied, once and within its
 * time, and the details are created or replaced with the IBAN and the holder it carries — never with what is sent now. Another
 * host's proposal, or one that is not there, is not found. The answer is the details that are now kept.
 *
 * An application asked for with an approval uses it before its transaction: the approval must be the caller's, granted, still valid,
 * never used, for this operation and for the proposal's digest — its id, its host, its IBAN and its holder. An application the
 * command then refuses gives the approval back. An application asked for without an approval needs the host's current password
 * (ADR 156): the person granting on Akoste's page is the proof on one path, the password on the other.
 */
export class ApplyBankDetailsProposalCommandHandler extends CommandHandler<ApplyBankDetailsProposalCommandEvent> {
  constructor(
    private readonly proposals: IBankDetailsProposalRepository,
    private readonly bankDetails: IBankDetailsRepository,
    private readonly hosts: IHosts,
    private readonly approvals: IApprovals,
    private readonly clock: Clock,
    private readonly passwords: IPasswordConfirmations,
  ) {
    super();
  }

  override async handle(
    operation: IOperation<ApplyBankDetailsProposalCommandEvent>,
  ): Promise<IOperation<ApplyBankDetailsProposalCommandEvent>> {
    const { payload } = operation.event;
    const accountId = operation.context.auth.subjectId;
    if (payload.approvalId === undefined || !accountId) return super.handle(operation);

    const proposal = await this.proposals.findById(payload.proposalId);
    const digest =
      proposal && proposal.hostId === accountId
        ? digestOfBankDetailsProposal({
            proposalId: payload.proposalId,
            hostId: accountId,
            iban: proposal.iban,
            holder: proposal.holder,
          })
        : '';
    const used = await this.approvals.use(
      payload.approvalId,
      accountId,
      operation.context.auth.clientId ?? null,
      'ApplyBankDetailsProposal',
      { id: payload.proposalId, arguments: {} },
      digest,
      this.clock(),
    );
    if (used.isFailure()) return operation.failed(used.error);

    const applied = await super.handle(operation);
    await settleApproval(this.approvals, payload.approvalId, accountId, applied, this.clock());
    return applied;
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: ApplyBankDetailsProposalCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute(
    { payload }: ApplyBankDetailsProposalCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return hostId;

    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());
    // The approval, used before this transaction, proved the person; without one, the password does.
    if (payload.approvalId === undefined && !(await this.passwords.confirms(hostId.data.value, payload.password))) {
      return Result.fail(new WrongPassword());
    }

    const proposal = await this.proposals.findById(payload.proposalId);
    if (!proposal || proposal.hostId !== hostId.data.value) {
      return Result.fail(new NotFoundException('Payments', 'Proposal of bank details not found'));
    }

    const at = this.clock();
    const applied = proposal.markApplied(at);
    if (applied.isFailure()) return applied;

    const existing = await this.bankDetails.findByHost(hostId.data.value);
    let details: BankDetails;
    if (existing) {
      const replaced = existing.replace(proposal.iban, proposal.holder, at);
      if (replaced.isFailure()) return replaced;
      details = existing;
    } else {
      const created = BankDetails.register(
        { hostId: hostId.data.value, iban: proposal.iban, holder: proposal.holder },
        at,
      );
      if (created.isFailure()) return created;
      details = created.data;
    }

    const savedProposal = await this.proposals.save(proposal);
    if (savedProposal.isFailure()) return savedProposal;
    const savedDetails = await this.bankDetails.save(details);
    if (savedDetails.isFailure()) return savedDetails;

    this.publishDomainEvents(proposal, context);
    this.publishDomainEvents(details, context);
    return Result.ok<BankDetailsView>(toBankDetailsView(details));
  }
}
