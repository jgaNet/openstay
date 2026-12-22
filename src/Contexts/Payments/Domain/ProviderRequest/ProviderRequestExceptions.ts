import { Exception } from '@Architecture/Domain';

/** The request is not held: it has a certain answer, or it is less than 23 hours old and still asked under its key (ADR 206). */
export class ProviderRequestNotHeld extends Exception {
  constructor(key: string) {
    super({
      service: 'Payments',
      type: 'ProviderRequestNotHeld',
      message: 'The request to the provider is not held: only a request held with no certain answer is released',
      context: { key },
    });
  }
}
