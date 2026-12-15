import { Exception } from '@Architecture/Domain';

/** A first name of 1 to 40 characters, and a last name of at most 40, neither only spaces when given (ADR 145). */
export class InvalidPassportName extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'InvalidPassportName',
      message: 'The first name has 1 to 40 characters, the last name at most 40',
    });
  }
}

/** A presentation of at most 500 characters (ADR 145). */
export class PassportPresentationTooLong extends Exception {
  constructor(length: number) {
    super({
      service: 'Accounts',
      type: 'PassportPresentationTooLong',
      message: 'The presentation has at most 500 characters',
      context: { length },
    });
  }
}

/** At most 10 languages, each of 1 to 30 characters (ADR 145). */
export class InvalidPassportLanguages extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'InvalidPassportLanguages',
      message: 'At most 10 languages, each of 1 to 30 characters',
    });
  }
}

/** A city of at most 80 characters (ADR 145). */
export class InvalidPassportCity extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'InvalidPassportCity', message: 'The city has at most 80 characters' });
  }
}

/** An element the passport does not have: photo, presentation, languages, city, since or stamps (ADR 145). */
export class UnknownPassportElement extends Exception {
  constructor(element: string) {
    super({
      service: 'Accounts',
      type: 'UnknownPassportElement',
      message: 'The passport has no such element',
      context: { element },
    });
  }
}

/** A photo that is not a JPEG, a PNG or a WebP of at most 5 MB that decodes, within 6000 pixels a side (ADR 145). */
export class PassportPhotoRefused extends Exception {
  constructor(reason: 'type' | 'size' | 'content' | 'dimensions') {
    super({
      service: 'Accounts',
      type: 'PassportPhotoRefused',
      message: 'The photo is a JPEG, a PNG or a WebP of at most 5 MB',
      context: { reason },
    });
  }
}

/** The passport has no photo to remove or to report (ADR 145). */
export class NoPassportPhoto extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'NoPassportPhoto', message: 'The passport has no photo' });
  }
}

/** An account reports a photo once; a second report of the same photo by the same account is refused (ADR 145). */
export class AlreadyReported extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'AlreadyReported', message: 'You already reported this photo' });
  }
}

/** A traveller does not report their own photo: they remove it (ADR 145). */
export class OwnPassportPhoto extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'OwnPassportPhoto', message: 'You cannot report your own photo' });
  }
}

/** A report says why, in 1 to 500 characters (ADR 145). */
export class InvalidReportReason extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'InvalidReportReason', message: 'A report says why, in 1 to 500 characters' });
  }
}

/** The usual guests: 1 to 16 adults and 0 to 16 children, whole numbers (ADR 145). */
export class InvalidTravelGuests extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'InvalidTravelGuests',
      message: 'From 1 to 16 adults and 0 to 16 children',
    });
  }
}

/** A setting looked for that is not in the list of listing settings (ADR 145, ADR 122). */
export class UnknownPreferredSetting extends Exception {
  constructor(setting: string) {
    super({
      service: 'Accounts',
      type: 'UnknownPreferredSetting',
      message: 'This setting is not in the list of listing settings',
      context: { setting },
    });
  }
}

/**
 * The passport is shown to a host who has a request or a booking of its traveller on one of their listings, to an administrator,
 * and to nobody else (ADR 145).
 */
export class PassportNotShared extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'PassportNotShared',
      message: 'This passport is shown only to the hosts its traveller asked to stay with',
    });
  }
}

/** A secret the source of randomness proposed that is not one a link may carry: at least 32 letters and digits. */
export class InvalidPassportPhotoUploadLink extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'InvalidPassportPhotoUploadLink',
      message: 'An upload link carries at least 32 letters and digits',
    });
  }
}

/** A link no passport ever opened. */
export class PassportPhotoUploadLinkNotFound extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'PassportPhotoUploadLinkNotFound', message: 'This upload link does not exist' });
  }
}

/** A link closed: used for a photo already, or replaced by a newer one. */
export class PassportPhotoUploadLinkClosed extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'PassportPhotoUploadLinkClosed',
      message: 'This upload link was used or replaced: ask for a new one',
    });
  }
}

/** A link past its thirty minutes. */
export class PassportPhotoUploadLinkExpired extends Exception {
  constructor(expiredAt: string) {
    super({
      service: 'Accounts',
      type: 'PassportPhotoUploadLinkExpired',
      message: 'This upload link has expired: ask for a new one',
      context: { expiredAt },
    });
  }
}
