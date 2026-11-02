import { IResult, Result } from '@Architecture/Domain';

import { IPaymentProvider, ProviderAccount } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { PaymentProviderUnavailable } from '@Contexts/Payments/Application/PaymentExceptions';

/**
 * The payment provider over HTTP, at `baseUrl`, with the key as a bearer token. A refusal, an answer that is not an account,
 * a silence or a service that cannot be reached is a failed Result, and nothing is recorded for it.
 */
export class HttpPaymentProvider implements IPaymentProvider {
  constructor(
    private readonly baseUrl: string,
    private readonly key: string,
    private readonly timeoutMs = 5000,
  ) {}

  async openAccount({
    reference,
    idempotencyKey,
  }: {
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderAccount>> {
    try {
      const response = await fetch(`${this.baseUrl.replace(/\/+$/, '')}/accounts`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.key}`,
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey,
        },
        body: JSON.stringify({ reference }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return Result.fail(new PaymentProviderUnavailable(`the provider answered ${response.status}`));
      }

      const body = (await response.json()) as Partial<ProviderAccount>;
      if (typeof body.id !== 'string' || typeof body.status !== 'string' || typeof body.onboardingUrl !== 'string') {
        return Result.fail(new PaymentProviderUnavailable('the provider answered an account it did not describe'));
      }
      return Result.ok({ id: body.id, status: body.status, onboardingUrl: body.onboardingUrl });
    } catch (error) {
      return Result.fail(new PaymentProviderUnavailable(error instanceof Error ? error.message : 'no answer'));
    }
  }
}
