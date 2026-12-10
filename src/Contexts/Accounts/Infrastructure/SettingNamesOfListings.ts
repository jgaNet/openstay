import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { IListingSettingNames } from '@Contexts/Accounts/Application/Ports/IListingSettingNames';

/**
 * Answers Accounts' ListingSettingNames port from Listings' read model (ADR 144): the names of the settings a listing may declare,
 * which the travel preferences may name. Accounts owns the question; this is the only place it is read from here.
 */
export class SettingNamesOfListings implements IListingSettingNames {
  constructor(private readonly listings: IListingQueries) {}

  names(): Promise<string[]> {
    return this.listings.settingNames();
  }
}
