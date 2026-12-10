import { Exception } from '@Architecture/Domain';

/** The provider's answer about a monthly donation's subscription does not describe one: it is refused, and nothing is moved (ADR 139). */
export class InvalidProviderDonationSubscription extends Exception {
  constructor(detail: string) {
    super({
      service: 'Payments',
      type: 'InvalidProviderDonationSubscription',
      message: 'The provider answered a monthly donation subscription that cannot be read',
      context: { detail },
    });
  }
}
