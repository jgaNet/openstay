import { IResult, Result } from '@Architecture/Domain';

import {
  AskedPayout,
  AskedRefund,
  IPaymentProvider,
  OpenedAccount,
  ProviderTransaction,
  StartedPayment,
} from '@Contexts/Payments/Application/Ports/IPaymentProvider';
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
    const body = await this.post('/accounts', { reference }, idempotencyKey);
    if (body.isFailure()) return body;

    const { id, onboardingUrl } = body.data as { id?: unknown; onboardingUrl?: unknown };
    if (typeof id !== 'string' || typeof onboardingUrl !== 'string') {
      return Result.fail(new PaymentProviderUnavailable('the provider gave no account'));
    }
    return Result.ok({ providerAccountId: id, onboardingUrl });
  }

  async startPayment({
    amount,
    reference,
    idempotencyKey,
  }: {
    amount: number;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<StartedPayment>> {
    const body = await this.post('/payments', { amount, reference }, idempotencyKey);
    if (body.isFailure()) return body;

    const { id, payUrl } = body.data as { id?: unknown; payUrl?: unknown };
    if (typeof id !== 'string' || typeof payUrl !== 'string') {
      return Result.fail(new PaymentProviderUnavailable('the provider gave no payment'));
    }
    return Result.ok({ providerPaymentId: id, payUrl });
  }

  async refund({
    providerPaymentId,
    amount,
    reference,
    idempotencyKey,
  }: {
    providerPaymentId: string;
    amount: number;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<AskedRefund>> {
    const body = await this.post('/refunds', { payment: providerPaymentId, amount, reference }, idempotencyKey);
    if (body.isFailure()) return body;

    const { id } = body.data as { id?: unknown };
    if (typeof id !== 'string') return Result.fail(new PaymentProviderUnavailable('the provider gave no refund'));
    return Result.ok({ providerRefundId: id });
  }

  async payOut({
    account,
    amount,
    reference,
    idempotencyKey,
  }: {
    account: string;
    amount: number;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<AskedPayout>> {
    const body = await this.post('/payouts', { account, amount, reference }, idempotencyKey);
    if (body.isFailure()) return body;

    const { id } = body.data as { id?: unknown };
    if (typeof id !== 'string') return Result.fail(new PaymentProviderUnavailable('the provider gave no payout'));
    return Result.ok({ providerPayoutId: id });
  }

  async transactions({ date }: { date: string }): Promise<IResult<ProviderTransaction[]>> {
    const body = await this.send('GET', `/transactions?date=${encodeURIComponent(date)}`);
    if (body.isFailure()) return body;

    if (!Array.isArray(body.data))
      return Result.fail(new PaymentProviderUnavailable('the provider gave no transactions'));
    const transactions: ProviderTransaction[] = [];
    for (const raw of body.data as Array<Record<string, unknown>>) {
      const { id, type, amount, reference, at } = raw ?? {};
      if (
        typeof id !== 'string' ||
        typeof type !== 'string' ||
        typeof amount !== 'number' ||
        typeof reference !== 'string' ||
        typeof at !== 'string'
      ) {
        return Result.fail(new PaymentProviderUnavailable('the provider gave a transaction it cannot read'));
      }
      transactions.push({ id, type, amount, reference, at });
    }
    return Result.ok(transactions);
  }

  /** Sends one call to the provider and answers its body, or the refusal when it is not configured or did not answer 2xx. */
  private post(path: string, payload: object, idempotencyKey: string): Promise<IResult<unknown>> {
    return this.send('POST', path, { payload, idempotencyKey });
  }

  /** Sends one call of `method` to the provider: a POST carries its payload and idempotency key; a GET carries neither. */
  private async send(
    method: 'GET' | 'POST',
    path: string,
    options: { payload?: object; idempotencyKey?: string } = {},
  ): Promise<IResult<unknown>> {
    const url = process.env.PAYMENT_PROVIDER_URL;
    if (!url) return Result.fail(new PaymentProviderUnavailable('PAYMENT_PROVIDER_URL is not set'));

    try {
      const response = await fetch(`${url.replace(/\/+$/, '')}${path}`, {
        method,
        headers: {
          ...(options.payload !== undefined ? { 'content-type': 'application/json' } : {}),
          authorization: `Bearer ${process.env.PAYMENT_PROVIDER_KEY ?? ''}`,
          ...(options.idempotencyKey !== undefined ? { 'idempotency-key': options.idempotencyKey } : {}),
        },
        body: options.payload !== undefined ? JSON.stringify(options.payload) : undefined,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (response.status < 200 || response.status >= 300) {
        await response.arrayBuffer().catch(() => undefined);
        return Result.fail(new PaymentProviderUnavailable(`the provider answered ${response.status}`));
      }
      return Result.ok(await response.json());
    } catch (error) {
      return Result.fail(new PaymentProviderUnavailable(String(error)));
    }
  }
}
