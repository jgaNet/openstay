/**
 * The names of the list of listing settings as Listings has it now (ADR 122, ADR 124): the shared list, then the ones administrators
 * accepted. Accounts asks it through a port it owns, to refuse a travel preference naming another (ADR 145).
 */
export interface IListingSettingNames {
  names(): Promise<string[]>;
}
