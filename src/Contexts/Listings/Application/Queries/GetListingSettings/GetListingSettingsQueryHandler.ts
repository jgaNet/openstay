import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { SETTING_FAMILIES, SettingFamily } from '@SharedKernel/Domain/ListingSettings';

import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { SETTING_LABELS, settingLanguageOf } from '@Contexts/Listings/Application/SettingLabels';

/** A family of settings, as a reader reads it: its name, its label, and each of its settings with its label. */
export interface ListingSettingFamilyView {
  family: SettingFamily;
  label: string;
  settings: { name: string; label: string }[];
}

/**
 * The settings a host describes a listing by and a traveller searches by (ADR 122), family by family, in the order of the
 * closed list, labelled in the reader's language (French, else English). Anyone reads them.
 */
export class GetListingSettingsQueryHandler extends QueryHandler<
  IListingQueries,
  { acceptLanguage?: string | null },
  IResult<ListingSettingFamilyView[]>
> {
  async execute(
    { acceptLanguage }: { acceptLanguage?: string | null },
    _context: ExecutionContext,
  ): Promise<IResult<ListingSettingFamilyView[]>> {
    const labels = SETTING_LABELS[settingLanguageOf(acceptLanguage)];
    return Result.ok(
      (Object.keys(SETTING_FAMILIES) as SettingFamily[]).map(family => ({
        family,
        label: labels.families[family],
        settings: SETTING_FAMILIES[family].map(name => ({ name, label: labels.settings[name] })),
      })),
    );
  }
}
