import { IResult, Result } from '@Architecture/Domain';

import {
  IPaymentProvider,
  ProviderAccount,
  ProviderPayment,
  ProviderPayout,
  ProviderRefund,
  ProviderTransaction,
} from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { PaymentProviderUnavailable } from '@Contexts/Payments/Application/PaymentExceptions';

/** A transaction the provider lists is an object with its id, type, amount, reference, object and moment, and nothing else is read. */
function isProviderTransaction(value: unknown): value is ProviderTransaction {
  if (value === null || typeof value !== 'object') return false;
  const t = value as Record<string, unknown>;
  return (
    typeof t.id === 'string' &&
    typeof t.type === 'string' &&
    typeof t.amount === 'number' &&
    typeof t.reference === 'string' &&
    typeof t.object === 'string' &&
    typeof t.at === 'string'
  );
}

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

  async createPayment({
    amount,
    currency,
    reference,
    idempotencyKey,
  }: {
    amount: number;
    currency: string;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderPayment>> {
    try {
      const response = await fetch(`${this.baseUrl.replace(/\/+$/, '')}/payments`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.key}`,
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey,
        },
        body: JSON.stringify({ amount, currency, reference }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return Result.fail(new PaymentProviderUnavailable(`the provider answered ${response.status}`));
      }

      const body = (await response.json()) as Partial<ProviderPayment> | null;
      if (body === null || typeof body !== 'object') {
        return Result.fail(new PaymentProviderUnavailable('the provider answered a payment it did not describe'));
      }
      // The payment's own checks are the aggregate's: the answer is handed on as the provider gave it.
      return Result.ok({
        id: body.id as string,
        amount: body.amount as number,
        currency: typeof body.currency === 'string' ? body.currency : currency,
        reference: body.reference as string,
        status: body.status as string,
        payUrl: body.payUrl as string,
      });
    } catch (error) {
      return Result.fail(new PaymentProviderUnavailable(error instanceof Error ? error.message : 'no answer'));
    }
  }

  async refund({
    payment,
    amount,
    currency,
    reference,
    idempotencyKey,
  }: {
    payment: string;
    amount: number;
    currency: string;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderRefund>> {
    try {
      const response = await fetch(`${this.baseUrl.replace(/\/+$/, '')}/refunds`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.key}`,
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey,
        },
        body: JSON.stringify({ payment, amount, currency, reference }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return Result.fail(new PaymentProviderUnavailable(`the provider answered ${response.status}`));
      }

      const body = (await response.json()) as Partial<ProviderRefund> | null;
      if (body === null || typeof body !== 'object') {
        return Result.fail(new PaymentProviderUnavailable('the provider answered a refund it did not describe'));
      }
      // The refund's own checks are the aggregate's: the answer is handed on as the provider gave it.
      return Result.ok({
        id: body.id as string,
        payment: body.payment as string,
        amount: body.amount as number,
        currency: typeof body.currency === 'string' ? body.currency : currency,
        reference: body.reference as string,
        status: body.status as string,
      });
    } catch (error) {
      return Result.fail(new PaymentProviderUnavailable(error instanceof Error ? error.message : 'no answer'));
    }
  }

  async payout({
    account,
    amount,
    currency,
    reference,
    idempotencyKey,
  }: {
    account: string;
    amount: number;
    currency: string;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderPayout>> {
    try {
      const response = await fetch(`${this.baseUrl.replace(/\/+$/, '')}/payouts`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.key}`,
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey,
        },
        body: JSON.stringify({ account, amount, currency, reference }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return Result.fail(new PaymentProviderUnavailable(`the provider answered ${response.status}`));
      }

      const body = (await response.json()) as Partial<ProviderPayout> | null;
      if (body === null || typeof body !== 'object') {
        return Result.fail(new PaymentProviderUnavailable('the provider answered a payout it did not describe'));
      }
      // The payout's own checks are the aggregate's: the answer is handed on as the provider gave it.
      return Result.ok({
        id: body.id as string,
        account: body.account as string,
        amount: body.amount as number,
        currency: typeof body.currency === 'string' ? body.currency : currency,
        reference: body.reference as string,
        status: body.status as string,
      });
    } catch (error) {
      return Result.fail(new PaymentProviderUnavailable(error instanceof Error ? error.message : 'no answer'));
    }
  }

  async fee({ amount, currency }: { amount: number; currency: string }): Promise<IResult<number>> {
    try {
      const response = await fetch(
        `${this.baseUrl.replace(/\/+$/, '')}/fees?amount=${encodeURIComponent(amount)}&currency=${encodeURIComponent(currency)}`,
        {
          headers: { authorization: `Bearer ${this.key}` },
          signal: AbortSignal.timeout(this.timeoutMs),
        },
      );
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return Result.fail(new PaymentProviderUnavailable(`the provider answered ${response.status}`));
      }

      const body = (await response.json()) as { fee?: unknown } | null;
      const fee = body?.fee;
      if (typeof fee !== 'number' || !Number.isInteger(fee) || fee < 0) {
        return Result.fail(new PaymentProviderUnavailable('the provider answered a fee it did not describe'));
      }
      return Result.ok(fee);
    } catch (error) {
      return Result.fail(new PaymentProviderUnavailable(error instanceof Error ? error.message : 'no answer'));
    }
  }

  async transactions({ date }: { date: string }): Promise<IResult<ProviderTransaction[]>> {
    try {
      const response = await fetch(
        `${this.baseUrl.replace(/\/+$/, '')}/transactions?date=${encodeURIComponent(date)}`,
        {
          headers: { authorization: `Bearer ${this.key}` },
          signal: AbortSignal.timeout(this.timeoutMs),
        },
      );
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return Result.fail(new PaymentProviderUnavailable(`the provider answered ${response.status}`));
      }

      const body = (await response.json()) as unknown;
      if (!Array.isArray(body) || !body.every(isProviderTransaction)) {
        return Result.fail(new PaymentProviderUnavailable('the provider answered transactions it did not describe'));
      }
      return Result.ok(
        body.map(t => ({
          id: t.id,
          type: t.type,
          amount: t.amount,
          currency:
            typeof (t as { currency?: unknown }).currency === 'string' ? (t as { currency: string }).currency : 'EUR',
          reference: t.reference,
          object: t.object,
          at: t.at,
        })),
      );
    } catch (error) {
      return Result.fail(new PaymentProviderUnavailable(error instanceof Error ? error.message : 'no answer'));
    }
  }
}
