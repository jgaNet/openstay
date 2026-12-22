import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ISettingProposalRepository } from '@Contexts/Listings/Domain/SettingProposal/Ports/ISettingProposalRepository';
import { digestOfSettingProposal } from '@Contexts/Listings/Domain/SettingProposal/SettingProposalDigest';
import { IAdministrators } from '@Contexts/Listings/Application/Ports/IAdministrators';
import { IApprovals } from '@Contexts/Listings/Application/Ports/IApprovals';
import { runOnApproval } from '@SharedKernel/Application/Approvals';
import { settingCatalogueOf } from '@Contexts/Listings/Application/SettingCatalogues';

import { AcceptSettingProposalCommandEvent } from './AcceptSettingProposalCommandEvent';

/**
 * An administrator accepts a proposed setting, once for every listing that proposed the same words (ADR 124). Only an administrator
 * decides: Accounts says who is one, through the port (ADR 3). The listings are settled by the reaction to the decision.
 */
export class AcceptSettingProposalCommandHandler extends CommandHandler<AcceptSettingProposalCommandEvent> {
  constructor(
    private readonly proposals: ISettingProposalRepository,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
    private readonly approvals: IApprovals,
  ) {
    super();
  }

  /** A decision asked with an approval (ADR 117) uses it first, for the proposal as it is now, and gives it back when refused. */
  override async handle(
    operation: IOperation<AcceptSettingProposalCommandEvent>,
  ): Promise<IOperation<AcceptSettingProposalCommandEvent>> {
    return runOnApproval(
      operation,
      this.approvals,
      'AcceptSettingProposal',
      {
        id: operation.event.payload.proposalId,
        arguments: {
          name: operation.event.payload.name,
          family: operation.event.payload.family,
          labels: operation.event.payload.labels,
        },
      },
      async () => {
        const proposal = await this.proposals.findById(operation.event.payload.proposalId);
        return proposal
          ? digestOfSettingProposal({ id: proposal.id, decided: proposal.decision?.outcome ?? null })
          : '';
      },
      this.clock(),
      each => super.handle(each),
    );
  }

  protected async guard(_: AcceptSettingProposalCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Listings', 'Only an administrator decides on a proposed setting'));
    }
    return Result.ok();
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: AcceptSettingProposalCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute({ payload }: AcceptSettingProposalCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const proposal = await this.proposals.findById(payload.proposalId);
    if (!proposal) return Result.fail(new NotFoundException('Listings', 'Setting proposal not found'));

    const decided = proposal.accept(
      { name: payload.name, family: payload.family, labels: payload.labels },
      await settingCatalogueOf(this.proposals),
      by.data,
      this.clock(),
    );
    if (decided.isFailure()) return decided;

    const saved = await this.proposals.save(proposal);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(proposal, context);
    return Result.ok({ id: proposal.id, outcome: proposal.decision?.outcome ?? null, setting: proposal.setting });
  }
}
