import {
  EventHandler,
  ExecutionContext,
  publishDomainEvents,
  publishIntegrationEvent,
} from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import {
  AdministratorAction,
  AdministratorDecidedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ISettingProposalRepository } from '@Contexts/Listings/Domain/SettingProposal/Ports/ISettingProposalRepository';
import { SettingProposal } from '@Contexts/Listings/Domain/SettingProposal/SettingProposal';
import {
  SettingProposalAcceptedEvent,
  SettingProposalMergedEvent,
  SettingProposalRefusedEvent,
} from '@Contexts/Listings/Domain/SettingProposal/SettingProposalEvents';
import { ListedSetting, listedSettings } from '@Contexts/Listings/Application/SettingCatalogues';

type SettingDecided = SettingProposalAcceptedEvent | SettingProposalMergedEvent | SettingProposalRefusedEvent;

/** What a decided proposal gives a listing that proposed it: the setting it now has, with its labels, or the refusal's reason. */
export function settlementOf(proposal: SettingProposal, listed: ListedSetting[]) {
  const decision = proposal.decision;
  if (!decision) throw new Error(`Setting proposal ${proposal.id} is not decided`);
  const setting = proposal.setting;
  return {
    proposalId: proposal.id,
    outcome: decision.outcome,
    setting,
    labels: listed.find(each => each.name === setting)?.labels ?? null,
    reason: decision.outcome === 'refused' ? decision.reason : null,
  };
}

/**
 * The reaction to an administrator's decision on a proposed setting (ADR 124): every listing that proposed the words is settled — the
 * proposal leaves it and, accepted or merged, the setting joins its settings — and the decision is an entry of the audit log
 * (AdministratorDecided, ADR 70), published through the outbox with them.
 */
export class SettingProposalDecisionHandler<E extends SettingDecided> extends EventHandler<E> {
  constructor(
    private readonly proposals: ISettingProposalRepository,
    private readonly listings: IListingRepository,
    private readonly action: AdministratorAction,
  ) {
    super();
  }

  async execute(event: E, context: ExecutionContext): Promise<IResult<unknown>> {
    const { proposalId, key, adminId, at } = event.payload;
    const proposal = await this.proposals.findById(proposalId);
    if (!proposal?.decision) throw new Error(`Setting proposal ${proposalId} is not decided`);
    const settlement = settlementOf(proposal, await listedSettings(this.proposals));

    for (const listing of await this.listings.findProposing(key)) {
      if (!listing.settleProposedSetting(key, settlement)) continue;
      const saved = await this.listings.save(listing);
      if (saved.isFailure()) return saved;
      publishDomainEvents(listing, context);
    }

    const decision = proposal.decision;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: this.action,
        subjectId: proposalId,
        adminId,
        note:
          decision.outcome === 'refused'
            ? `${proposal.wording}: ${decision.reason}`
            : `${proposal.wording} → ${proposal.setting ?? ''}`,
        at,
      }),
      context,
    );
    return Result.ok();
  }
}
