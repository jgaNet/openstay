import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { SettingProposedEvent } from '@Contexts/Listings/Domain/Listing/ListingEvents';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ISettingProposalRepository } from '@Contexts/Listings/Domain/SettingProposal/Ports/ISettingProposalRepository';
import { settingFamilyOf } from '@Contexts/Listings/Domain/SettingProposal/SettingCatalogue';
import { SettingProposal } from '@Contexts/Listings/Domain/SettingProposal/SettingProposal';
import { SettingWording } from '@Contexts/Listings/Domain/SettingProposal/SettingWording';
import { listedSettings } from '@Contexts/Listings/Application/SettingCatalogues';
import { settlementOf } from '@Contexts/Listings/Application/Events/SettingProposalDecisionHandler';

/**
 * Opens the proposal of the words a listing proposed, when no listing proposed them before (ADR 124): one proposal per wording, in
 * the administrators' queue. Words decided between the proposal and this reaction are settled on the listing at once, as the
 * decision's own reaction would have.
 */
export class SettingProposedHandler extends EventHandler<SettingProposedEvent> {
  constructor(
    private readonly proposals: ISettingProposalRepository,
    private readonly listings: IListingRepository,
  ) {
    super();
  }

  async execute(event: SettingProposedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { listingId, key, wording, family, at } = event.payload;
    const existing = await this.proposals.findByKey(key);

    if (!existing) {
      const words = SettingWording.from(wording);
      const kind = settingFamilyOf(family);
      if (words.isFailure() || kind.isFailure()) throw new Error(`Listing ${listingId} proposed invalid words`);
      const proposal = SettingProposal.open(words.data, kind.data, new Date(at));
      const saved = await this.proposals.save(proposal);
      if (saved.isFailure()) return saved;
      publishDomainEvents(proposal, context);
      return Result.ok();
    }

    if (!existing.decision) return Result.ok();
    const listing = await this.listings.findById(listingId);
    if (!listing?.settleProposedSetting(key, settlementOf(existing, await listedSettings(this.proposals)))) {
      return Result.ok();
    }
    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    publishDomainEvents(listing, context);
    return Result.ok();
  }
}
