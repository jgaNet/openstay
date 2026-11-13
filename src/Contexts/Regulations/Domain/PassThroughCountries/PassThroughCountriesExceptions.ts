import { Exception } from '@Architecture/Domain';

/** A country where a card fee may be passed on is one of the countries OpenStay lists, by its code in capitals. */
export class InvalidPassThroughCountry extends Exception {
  constructor(country: unknown) {
    super({
      service: 'Regulations',
      type: 'InvalidPassThroughCountry',
      message: 'A country is one of the codes OpenStay lists, in capitals',
      context: { country },
    });
  }
}
