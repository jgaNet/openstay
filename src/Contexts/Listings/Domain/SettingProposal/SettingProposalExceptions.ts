import { Exception } from '@Architecture/Domain';
import { SETTING_FAMILIES } from '@SharedKernel/Domain/ListingSettings';

/** The refusals of a host's proposal of a setting and of an administrator's decision on it (ADR 124): one class per rule. */

/** A wording is 1 to 40 characters, and not only spaces. */
export class InvalidSettingWording extends Exception {
  constructor(wording: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidSettingWording',
      message: 'A proposed setting is worded in 1 to 40 characters, and is not only spaces',
      context: { wording },
    });
  }
}

/** A setting belongs to one of the four families of ADR 122. */
export class UnknownSettingFamily extends Exception {
  constructor(family: unknown) {
    super({
      service: 'Listings',
      type: 'UnknownSettingFamily',
      message: `${JSON.stringify(family)} is not a family of settings: the families are ${Object.keys(SETTING_FAMILIES).join(', ')}`,
      context: { family, families: Object.keys(SETTING_FAMILIES) },
    });
  }
}

/** The wording reads as a setting already on the list, or one accepted or merged before: the host declares that one. */
export class SettingAlreadyListed extends Exception {
  constructor(setting: string) {
    super({
      service: 'Listings',
      type: 'SettingAlreadyListed',
      message: `This setting is already on the list, as ${JSON.stringify(setting)}: declare it with the listing's settings`,
      context: { setting },
    });
  }
}

/** The wording reads as a proposal an administrator refused: the decision holds for every listing, then and later. */
export class SettingRefused extends Exception {
  constructor(wording: string) {
    super({
      service: 'Listings',
      type: 'SettingRefused',
      message: 'An administrator already refused this setting',
      context: { wording },
    });
  }
}

/** The listing already proposes the same words, waiting for a decision. */
export class SettingAlreadyProposed extends Exception {
  constructor(wording: string) {
    super({
      service: 'Listings',
      type: 'SettingAlreadyProposed',
      message: 'The listing already proposes this setting, waiting for a decision',
      context: { wording },
    });
  }
}

/** A listing has three proposals waiting at most. */
export class TooManySettingProposals extends Exception {
  constructor(waiting: number) {
    super({
      service: 'Listings',
      type: 'TooManySettingProposals',
      message: 'A listing has three proposed settings waiting at most',
      context: { waiting, most: 3 },
    });
  }
}

/** A proposal is decided once. */
export class SettingProposalAlreadyDecided extends Exception {
  constructor(outcome: string) {
    super({
      service: 'Listings',
      type: 'SettingProposalAlreadyDecided',
      message: `The proposal is already decided (${outcome})`,
      context: { outcome },
    });
  }
}

/** The name an accepted setting is searched by: lower case letters and digits, in words joined by hyphens, 2 to 40 characters. */
export class InvalidSettingName extends Exception {
  constructor(name: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidSettingName',
      message: 'A setting is named in lower case letters and digits, in words joined by hyphens, 2 to 40 characters',
      context: { name },
    });
  }
}

/** A label of an accepted setting, in French or in English, is 1 to 40 characters, and not only spaces. */
export class InvalidSettingLabel extends Exception {
  constructor(language: string, label: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidSettingLabel',
      message: `The ${language === 'fr' ? 'French' : 'English'} label of a setting is 1 to 40 characters, and is not only spaces`,
      context: { language, label },
    });
  }
}

/** The reason an administrator gives when refusing a proposal, which the host reads: 1 to 500 characters. */
export class InvalidSettingRefusalReason extends Exception {
  constructor(length: number | null) {
    super({
      service: 'Listings',
      type: 'InvalidSettingRefusalReason',
      message: 'The reason of a refusal is 1 to 500 characters',
      context: { length },
    });
  }
}
