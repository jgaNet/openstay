import { IResult, Result } from '@Architecture/Domain';

import { IPaymentProvider, ProviderAccount } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { PaymentProviderUnavailable } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';

const TIMEOUT_MS = 10_000;

/** The provider at PAYMENT_PROVIDER_URL, spoken to in JSON with the key as a bearer token. */
export class HttpPaymentProvider implements IPaymentProvider {
  constructor(
    private url: string,
    private key: string,
  ) {}

  async openAccount({
    reference,
    idempotencyKey,
  }: {
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderAccount>> {
    try {
      const response = await fetch(`${this.url.replace(/\/+$/, '')}/accounts`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.key}`,
          'idempotency-key': idempotencyKey,
        },
        body: JSON.stringify({ reference }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) return Result.fail(new PaymentProviderUnavailable(`The provider answered ${response.status}`));

      const body = (await response.json()) as Partial<ProviderAccount>;
      return Result.ok({
        id: String(body.id ?? ''),
        status: String(body.status ?? ''),
        onboardingUrl: String(body.onboardingUrl ?? ''),
      });
    } catch {
      return Result.fail(new PaymentProviderUnavailable());
    }
  }
}

/** No provider is configured: what needs one is refused, and everything else works as before. */
export class UnconfiguredPaymentProvider implements IPaymentProvider {
  async openAccount(): Promise<IResult<ProviderAccount>> {
    return Result.fail(new PaymentProviderUnavailable('No payment provider is configured'));
  }
}
