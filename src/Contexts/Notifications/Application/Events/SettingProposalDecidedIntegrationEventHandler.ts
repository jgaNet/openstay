import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { SettingProposalDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ListingIntegrationEvents';

import { SettingProposalNoticeOwing } from '@Contexts/Notifications/Domain/SettingProposalNotice/SettingProposalNoticeOwing';

/**
 * The anti-corruption reaction to Listings' decision on a proposed setting: the host who proposed it is owed the notice that tells
 * them what was decided (ADR 124). Listings' payload is read here and nowhere else in this context.
 */
export class SettingProposalDecidedIntegrationEventHandler extends EventHandler<SettingProposalDecidedIntegrationEvent> {
  constructor(private readonly owing: SettingProposalNoticeOwing) {
    super();
  }

  async execute(event: SettingProposalDecidedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, hostId, listingId, title, wording, outcome, setting, labels, reason } = event.payload;
    const owed = await this.owing.owe({
      id,
      kind: 'setting-proposal-decided',
      hostId,
      listingId,
      title,
      wording,
      outcome,
      setting,
      labels,
      reason,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
