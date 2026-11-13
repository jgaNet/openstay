import { Exception } from '@Architecture/Domain';

/** A city is named by at least one character other than spaces. */
export class InvalidCity extends Exception {
  constructor() {
    super({
      service: 'Regulations',
      type: 'InvalidCity',
      message: 'A city is named by its name',
    });
  }
}

/** A city that requires a registration number needs the format the number must have. */
export class RegistrationPatternRequired extends Exception {
  constructor() {
    super({
      service: 'Regulations',
      type: 'RegistrationPatternRequired',
      message: 'A city that requires a registration number names the pattern it must match',
    });
  }
}

/**
 * A city's tourist tax rule is a per-guest-night amount of 0 or more, or a percent of 1 to 10 with a cap of 0 or more, and children
 * under 1 to 18 when it exempts any (feature 91, ADR 90).
 */
export class InvalidTouristTaxRule extends Exception {
  constructor() {
    super({
      service: 'Regulations',
      type: 'InvalidTouristTaxRule',
      message:
        "A city's tourist tax is per-guest-night with a whole amount of 0 or more, or percent with a whole percent of 1 to 10 and a cap of 0 or more, and children under 1 to 18 when it exempts any",
    });
  }
}

/** A tourist tax rule starts on a day, written `YYYY-MM-DD` as a real calendar day (feature 92, ADR 91). */
export class InvalidTouristTaxFrom extends Exception {
  constructor() {
    super({
      service: 'Regulations',
      type: 'InvalidTouristTaxFrom',
      message: 'A tourist tax rule starts on a day, written YYYY-MM-DD',
    });
  }
}

/** A tourist tax rule cannot start before today: an administrator announces it on or before the day it starts (feature 92, ADR 91). */
export class TouristTaxFromInPast extends Exception {
  constructor() {
    super({
      service: 'Regulations',
      type: 'TouristTaxFromInPast',
      message: 'A tourist tax rule cannot start before today',
    });
  }
}

/** A city's night cap is a whole number of nights from 1 to 365, or `null` to lift it (feature 93, ADR 92). */
export class InvalidNightCap extends Exception {
  constructor() {
    super({
      service: 'Regulations',
      type: 'InvalidNightCap',
      message: "A city's night cap is a whole number of nights from 1 to 365, or none to lift it",
    });
  }
}
