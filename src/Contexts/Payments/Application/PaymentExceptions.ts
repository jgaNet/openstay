import { Exception } from '@Architecture/Domain';

/** Without `PAYMENT_PROVIDER_URL` there is no provider: whatever needs one is refused, and nothing else is. */
export class PaymentProviderNotConfigured extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'PaymentProviderNotConfigured',
      message: 'No payment provider is configured on this server',
    });
  }
}

/**
 * What a request to the provider is known to have done (ADR 199), when the provider says it:
 * - `refused`: the provider answered that it did nothing (a 4xx), and says so again to the same key;
 * - `unreachable`: the provider did nothing, and the same request may be made again under the same key (a 429, a request under the
 *   key still in progress);
 * - `ambiguous`: nobody knows whether the provider did it (a 5xx, no answer, an answer that cannot be read): the request is made again
 *   under the same key only, which the provider answers with what it did.
 */
export type ProviderOutcome = 'refused' | 'unreachable' | 'ambiguous';

/** The provider refused the request, or did not answer one that can be read; the request may be made again. */
export class PaymentProviderUnavailable extends Exception {
  constructor(
    reason: string,
    readonly outcome?: ProviderOutcome,
  ) {
    super({
      service: 'Payments',
      type: 'PaymentProviderUnavailable',
      message: 'The payment provider did not complete the request; try again',
      context: outcome ? { reason, outcome } : { reason },
    });
  }
}
