import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { SETTINGS, SettingName } from '@SharedKernel/Domain/ListingSettings';

import { InvalidSettings, RepeatedSetting, UnknownSetting } from './ListingExceptions';

export interface SettingsDetails {
  names: SettingName[];
}

/**
 * Where a place is and what kind of place it is: a set of settings from the closed list (ADR 122), kept in the order the
 * host gave them. It is validated as a whole: every name is on the list, and none is named twice. Until the host
 * declares them it is empty, and a listing may be published so.
 */
export class Settings extends ValueObject<SettingsDetails> {
  static create(raw: unknown): IResult<Settings> {
    if (!Array.isArray(raw)) return Result.fail(new InvalidSettings(raw));

    const names: SettingName[] = [];
    for (const each of raw) {
      if (!(SETTINGS as readonly unknown[]).includes(each)) return Result.fail(new UnknownSetting(each));
      if (names.includes(each as SettingName)) return Result.fail(new RepeatedSetting(each));
      names.push(each as SettingName);
    }
    return Result.ok(new Settings({ names }));
  }

  /** The settings a listing has until its host declares them: none. */
  static unset(): Settings {
    return new Settings({ names: [] });
  }

  get names(): SettingName[] {
    return [...this.value.names];
  }

  protected equalsValue(a: SettingsDetails, b: SettingsDetails): boolean {
    return a.names.length === b.names.length && a.names.every((name, i) => name === b.names[i]);
  }
}
