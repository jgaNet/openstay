import { Exception } from '@Architecture/Domain';

/** An establishment's name is 1 to 100 characters, and not only spaces. */
export class InvalidEstablishmentName extends Exception {
  constructor(name: unknown) {
    super({
      service: 'Hotels',
      type: 'InvalidEstablishmentName',
      message: 'An establishment’s name is 1 to 100 characters, and not only spaces',
      context: { name },
    });
  }
}

/** An establishment's description is 0 to 5,000 characters. */
export class InvalidEstablishmentDescription extends Exception {
  constructor(length: number) {
    super({
      service: 'Hotels',
      type: 'InvalidEstablishmentDescription',
      message: 'An establishment’s description is 0 to 5,000 characters',
      context: { length },
    });
  }
}

/** An establishment's address is 1 to 500 characters, and not only spaces. */
export class InvalidEstablishmentAddress extends Exception {
  constructor(address: unknown) {
    super({
      service: 'Hotels',
      type: 'InvalidEstablishmentAddress',
      message: 'An establishment’s address is 1 to 500 characters, and not only spaces',
      context: { address },
    });
  }
}

/** An establishment's city is 1 to 100 characters, and not only spaces. */
export class InvalidEstablishmentCity extends Exception {
  constructor(city: unknown) {
    super({
      service: 'Hotels',
      type: 'InvalidEstablishmentCity',
      message: 'An establishment’s city is 1 to 100 characters, and not only spaces',
      context: { city },
    });
  }
}

/** An establishment's country is its ISO 3166-1 alpha-2 code, two capitals, and one a listing may be in. */
export class InvalidEstablishmentCountry extends Exception {
  constructor(country: unknown) {
    super({
      service: 'Hotels',
      type: 'InvalidEstablishmentCountry',
      message: 'An establishment’s country is its ISO 3166-1 alpha-2 code, in capitals, and one a listing may be in',
      context: { country },
    });
  }
}

/** Reception hours are two times of day, HH:MM, the opening one before the closing one. */
export class InvalidReceptionHours extends Exception {
  constructor(hours: unknown) {
    super({
      service: 'Hotels',
      type: 'InvalidReceptionHours',
      message: 'Reception hours are two times of day, HH:MM, the opening before the closing',
      context: { hours },
    });
  }
}

/** An establishment belongs to an organisation whose owner declared its trader information (ADR 80, ADR 109). */
export class TraderInformationRequired extends Exception {
  constructor(organisationId: string) {
    super({
      service: 'Hotels',
      type: 'TraderInformationRequired',
      message: 'The organisation’s owner declares its trader information before it opens an establishment',
      context: { organisationId },
    });
  }
}

/** An establishment's place on the map is a latitude from −90 to 90 and a longitude from −180 to 180, in degrees, both finite. */
export class InvalidEstablishmentLocation extends Exception {
  constructor(location: unknown) {
    super({
      service: 'Hotels',
      type: 'InvalidEstablishmentLocation',
      message: 'An establishment’s place is a latitude from -90 to 90 and a longitude from -180 to 180, in degrees',
      context: { location },
    });
  }
}

/** The language an establishment's description is written in is a tag: two or three letters, optionally a region (`fr`, `en-GB`). */
export class InvalidEstablishmentLanguage extends Exception {
  constructor(language: unknown) {
    super({
      service: 'Hotels',
      type: 'InvalidEstablishmentLanguage',
      message: 'An establishment’s language is a tag such as fr, en or en-GB',
      context: { language },
    });
  }
}
