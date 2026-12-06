import { IResult, Result } from '@Architecture/Domain';
import { SETTING_FAMILIES, SettingFamily } from '@SharedKernel/Domain/ListingSettings';

import { UnknownSettingFamily } from './SettingProposalExceptions';

/** What the list already says of a wording's key: a setting it reads as, or a refusal it was given. */
export type SettingVerdict = { listed: string } | { refused: true } | null;

/**
 * The list of settings as it stands (ADR 124): the shared list of ADR 122 followed by the settings administrators accepted, and what
 * every decided wording reads as. The application builds it from the shared list, its labels and the decided proposals; the domain
 * reads it to decide a declaration, a proposal and an acceptance.
 */
export class SettingCatalogue {
  constructor(
    private readonly names: ReadonlySet<string>,
    private readonly verdicts: ReadonlyMap<string, SettingVerdict>,
  ) {}

  /** Whether a listing may be described by `name`. */
  has(name: string): boolean {
    return this.names.has(name);
  }

  /** What the list says of a wording's key: the setting it already is, a refusal, or nothing. */
  verdictOf(key: string): SettingVerdict {
    return this.verdicts.get(key) ?? null;
  }
}

/** A family of ADR 122, or the refusal that names the four. */
export function settingFamilyOf(raw: unknown): IResult<SettingFamily> {
  return typeof raw === 'string' && Object.keys(SETTING_FAMILIES).includes(raw)
    ? Result.ok(raw as SettingFamily)
    : Result.fail(new UnknownSettingFamily(raw));
}
