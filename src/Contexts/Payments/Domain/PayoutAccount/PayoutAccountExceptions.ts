import { Exception } from '@Architecture/Domain';

/** The refusals of the PayoutAccount aggregate: one class per rule, so that a client can act on each differently. */

/** Only a host has a payout account or bank details. */
export class NotAHost extends Exception {
  constructor() {
    super({ service: 'Payments', type: 'NotAHost', message: 'Only a host has a payout account or bank details' });
  }
}

/** The provider must answer with the id of the account it opened. */
export class InvalidProviderAccount extends Exception {
  constructor(providerAccountId: unknown) {
    super({
      service: 'Payments',
      type: 'InvalidProviderAccount',
      message: 'The provider opened an account without an id',
      context: { providerAccountId },
    });
  }
}

/** An account the provider has just opened is pending: it is enabled or disabled only by the provider's later word. */
export class ProviderAccountNotPending extends Exception {
  constructor(status: unknown) {
    super({
      service: 'Payments',
      type: 'ProviderAccountNotPending',
      message: 'A payout account the provider has just opened is pending',
      context: { status },
    });
  }
}

/** The host finishes the onboarding at the link the provider gave; a link that is not there cannot be followed. */
export class InvalidOnboardingUrl extends Exception {
  constructor(onboardingUrl: unknown) {
    super({
      service: 'Payments',
      type: 'InvalidOnboardingUrl',
      message: 'The provider gave an onboarding link that is empty',
      context: { onboardingUrl },
    });
  }
}

/** The schedule is `daily` or `weekly`, and nothing else (ADR 49). */
export class InvalidPayoutSchedule extends Exception {
  constructor(schedule: unknown) {
    super({
      service: 'Payments',
      type: 'InvalidPayoutSchedule',
      message: 'A host is paid daily or weekly',
      context: { schedule: String(schedule) },
    });
  }
}

/** A weekly schedule is paid on a weekday, Monday to Sunday: a weekly schedule with none is refused (ADR 49). */
export class InvalidWeekday extends Exception {
  constructor(weekday: unknown) {
    super({
      service: 'Payments',
      type: 'InvalidWeekday',
      message: 'A weekly payout is paid on a weekday, from monday to sunday',
      context: { weekday: String(weekday) },
    });
  }
}
