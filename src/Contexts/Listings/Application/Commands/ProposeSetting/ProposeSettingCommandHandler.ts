import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ISettingProposalRepository } from '@Contexts/Listings/Domain/SettingProposal/Ports/ISettingProposalRepository';
import { settingFamilyOf } from '@Contexts/Listings/Domain/SettingProposal/SettingCatalogue';
import { SettingWording } from '@Contexts/Listings/Domain/SettingProposal/SettingWording';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';
import { settingCatalogueOf } from '@Contexts/Listings/Application/SettingCatalogues';

import { ProposeSettingCommandEvent } from './ProposeSettingCommandEvent';

/**
 * Proposes a setting the list lacks for the host's listing (ADR 124): the listing decides, from the list as it stands, whether the
 * words are new, already a setting, or refused before; the proposal it records is opened for the administrators by its reaction.
 */
export class ProposeSettingCommandHandler extends CommandHandler<ProposeSettingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
    private readonly proposals: ISettingProposalRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ProposeSettingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const wording = SettingWording.from(payload.wording);
    if (wording.isFailure()) return wording;
    const family = settingFamilyOf(payload.family);
    if (family.isFailure()) return family;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const proposed = listing.proposeSetting(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      wording.data,
      family.data,
      await settingCatalogueOf(this.proposals),
      this.clock(),
    );
    if (proposed.isFailure()) return proposed;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok({ id: payload.listingId, key: wording.data.key, wording: wording.data.text });
  }
}
