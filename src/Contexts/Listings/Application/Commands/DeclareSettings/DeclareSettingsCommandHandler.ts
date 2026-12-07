import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Settings } from '@Contexts/Listings/Domain/Listing/Settings';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';
import { ISettingProposalRepository } from '@Contexts/Listings/Domain/SettingProposal/Ports/ISettingProposalRepository';
import { settingCatalogueOf } from '@Contexts/Listings/Application/SettingCatalogues';

import { DeclareSettingsCommandEvent } from './DeclareSettingsCommandEvent';

/** Declares the settings of the host's listing, from the list as it stands (ADR 122, ADR 124), when the host asks and it is not archived. */
export class DeclareSettingsCommandHandler extends CommandHandler<DeclareSettingsCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
    private readonly proposals: ISettingProposalRepository,
  ) {
    super();
  }

  async execute({ payload }: DeclareSettingsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const settings = Settings.create(payload.settings, await settingCatalogueOf(this.proposals));
    if (settings.isFailure()) return settings;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const declared = listing.declareSettings(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      settings.data,
    );
    if (declared.isFailure()) return declared;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
