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
