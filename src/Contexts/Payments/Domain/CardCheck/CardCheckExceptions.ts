import { Exception } from '@Architecture/Domain';

/** The provider's answer about a card check does not describe one: it is refused, and nothing changes (the free-hosting storm). */
export class InvalidProviderCardCheck extends Exception {
  constructor(detail: string) {
    super({
      service: 'Payments',
      type: 'InvalidProviderCardCheck',
      message: 'The provider answered a card check that cannot be read',
      context: { detail },
    });
  }
}
