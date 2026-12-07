import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { SettingCatalogue } from '@Contexts/Listings/Domain/SettingProposal/SettingCatalogue';

import { InvalidSettings, RepeatedSetting, UnknownSetting } from './ListingExceptions';

export interface SettingsDetails {
  names: string[];
}

/**
 * Where a place is and what kind of place it is: a set of settings from the list (ADR 122) — the shared one and the ones
 * administrators accepted (ADR 124) — kept in the order the host gave them. It is validated as a whole: every name is on the list,
 * and none is named twice. Until the host declares them it is empty, and a listing may be published so.
 */
export class Settings extends ValueObject<SettingsDetails> {
  static create(raw: unknown, catalogue: SettingCatalogue): IResult<Settings> {
    if (!Array.isArray(raw)) return Result.fail(new InvalidSettings(raw));

    const names: string[] = [];
    for (const each of raw) {
      if (typeof each !== 'string' || !catalogue.has(each)) return Result.fail(new UnknownSetting(each));
      if (names.includes(each)) return Result.fail(new RepeatedSetting(each));
      names.push(each);
    }
    return Result.ok(new Settings({ names }));
  }

  /**
   * The settings a stored listing has: names, each once. They are not held to the list as it is now: a name was on it when the
   * listing took it, and an accepted setting stays on it.
   */
  static restore(raw: unknown): IResult<Settings> {
    if (!Array.isArray(raw)) return Result.fail(new InvalidSettings(raw));
    const names: string[] = [];
    for (const each of raw) {
      if (typeof each !== 'string' || each.length === 0) return Result.fail(new UnknownSetting(each));
      if (names.includes(each)) return Result.fail(new RepeatedSetting(each));
      names.push(each);
    }
    return Result.ok(new Settings({ names }));
  }

  /** The same settings with `name` added at the end, or these when they have it already. */
  with(name: string): Settings {
    return this.value.names.includes(name) ? this : new Settings({ names: [...this.value.names, name] });
  }

  /** The settings a listing has until its host declares them: none. */
  static unset(): Settings {
    return new Settings({ names: [] });
  }

  get names(): string[] {
    return [...this.value.names];
  }

  protected equalsValue(a: SettingsDetails, b: SettingsDetails): boolean {
    return a.names.length === b.names.length && a.names.every((name, i) => name === b.names[i]);
  }
}
