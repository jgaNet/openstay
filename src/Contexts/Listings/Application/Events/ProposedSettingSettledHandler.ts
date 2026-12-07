import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { SettingProposalDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ListingIntegrationEvents';

import { ProposedSettingSettledEvent } from '@Contexts/Listings/Domain/Listing/ListingEvents';

/**
 * Tells the host what an administrator decided on the setting they proposed for a listing (ADR 124), in the words of the shared
 * contract: Notifications owes them a notice. One per listing and decision, the same id on every delivery.
 */
export class ProposedSettingSettledHandler extends EventHandler<ProposedSettingSettledEvent> {
  async execute(event: ProposedSettingSettledEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { listingId, hostId, title, proposalId, wording, outcome, setting, labels, reason } = event.payload;
    publishIntegrationEvent(
      SettingProposalDecidedIntegrationEvent.set({
        id: `${proposalId}:${listingId}`,
        listingId,
        hostId,
        title,
        wording,
        outcome,
        setting,
        labels,
        reason,
      }),
      context,
    );
    return Result.ok();
  }
}
