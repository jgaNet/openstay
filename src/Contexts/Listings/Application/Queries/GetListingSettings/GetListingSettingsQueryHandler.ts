import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { SETTING_FAMILIES, SettingFamily } from '@SharedKernel/Domain/ListingSettings';

import { ISettingProposalRepository } from '@Contexts/Listings/Domain/SettingProposal/Ports/ISettingProposalRepository';
import { SETTING_LABELS, settingLanguageOf } from '@Contexts/Listings/Application/SettingLabels';
import { listedSettings } from '@Contexts/Listings/Application/SettingCatalogues';

/** A family of settings, as a reader reads it: its name, its label, and each of its settings with its label. */
export interface ListingSettingFamilyView {
  family: SettingFamily;
  label: string;
  settings: { name: string; label: string }[];
}

/**
 * The settings a host describes a listing by and a traveller searches by (ADR 122), family by family, in the order of the
 * shared list followed by the settings administrators accepted (ADR 124), labelled in the reader's language (French, else English).
 * Anyone reads them.
 */
export class GetListingSettingsQueryHandler extends QueryHandler<
  ISettingProposalRepository,
  { acceptLanguage?: string | null },
  IResult<ListingSettingFamilyView[]>
> {
  async execute(
    { acceptLanguage }: { acceptLanguage?: string | null },
    _context: ExecutionContext,
  ): Promise<IResult<ListingSettingFamilyView[]>> {
    const language = settingLanguageOf(acceptLanguage);
    const listed = await listedSettings(this.queries);
    return Result.ok(
      (Object.keys(SETTING_FAMILIES) as SettingFamily[]).map(family => ({
        family,
        label: SETTING_LABELS[language].families[family],
        settings: listed
          .filter(each => each.family === family)
          .map(each => ({ name: each.name, label: each.labels[language] })),
      })),
    );
  }
}
