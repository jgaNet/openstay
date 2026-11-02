import { IResult, Result } from '@Architecture/Domain';

import { IPaymentProvider, OpenedAccount } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { PaymentProviderUnavailable } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';

/**
 * The provider over HTTP, at PAYMENT_PROVIDER_URL with the bearer key PAYMENT_PROVIDER_KEY. Both are read when a call
 * is made, so that a server started without them starts, and what needs the provider is refused.
 */
export class HttpPaymentProvider implements IPaymentProvider {
  constructor(private readonly timeoutMs: number = 10000) {}

  async openAccount({
    reference,
    idempotencyKey,
  }: {
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<OpenedAccount>> {
    const url = process.env.PAYMENT_PROVIDER_URL;
    if (!url) return Result.fail(new PaymentProviderUnavailable('PAYMENT_PROVIDER_URL is not set'));

    try {
      const response = await fetch(`${url.replace(/\/+$/, '')}/accounts`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${process.env.PAYMENT_PROVIDER_KEY ?? ''}`,
          'idempotency-key': idempotencyKey,
        },
        body: JSON.stringify({ reference }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (response.status < 200 || response.status >= 300) {
        await response.arrayBuffer().catch(() => undefined);
        return Result.fail(new PaymentProviderUnavailable(`the provider answered ${response.status}`));
      }
      const body = (await response.json()) as { id?: unknown; onboardingUrl?: unknown };
      if (typeof body.id !== 'string' || typeof body.onboardingUrl !== 'string') {
        return Result.fail(new PaymentProviderUnavailable('the provider gave no account'));
      }
      return Result.ok({ providerAccountId: body.id, onboardingUrl: body.onboardingUrl });
    } catch (error) {
      return Result.fail(new PaymentProviderUnavailable(String(error)));
    }
  }
}
