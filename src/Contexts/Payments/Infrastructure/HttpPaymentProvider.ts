import { IResult, Result } from '@Architecture/Domain';

import {
  IPaymentProvider,
  ProviderAccount,
  ProviderPayment,
  ProviderPayout,
  ProviderRefund,
  ProviderTransaction,
} from '@Contexts/Payments/Application/Ports/IPaymentProvider';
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
    const body = await this.post<Partial<ProviderAccount>>('/accounts', { reference }, idempotencyKey);
    if (body.isFailure()) return body;
    return Result.ok({
      id: String(body.data.id ?? ''),
      status: String(body.data.status ?? ''),
      onboardingUrl: String(body.data.onboardingUrl ?? ''),
    });
  }

  async createPayment({
    amount,
    reference,
    idempotencyKey,
  }: {
    amount: number;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderPayment>> {
    const body = await this.post<Partial<ProviderPayment>>('/payments', { amount, reference }, idempotencyKey);
    if (body.isFailure()) return body;
    return Result.ok({
      id: String(body.data.id ?? ''),
      amount: Number(body.data.amount),
      reference: String(body.data.reference ?? ''),
      status: String(body.data.status ?? ''),
      payUrl: String(body.data.payUrl ?? ''),
    });
  }

  async createRefund({
    payment,
    amount,
    reference,
    idempotencyKey,
  }: {
    payment: string;
    amount: number;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderRefund>> {
    const body = await this.post<Partial<ProviderRefund>>('/refunds', { payment, amount, reference }, idempotencyKey);
    if (body.isFailure()) return body;
    return Result.ok({
      id: String(body.data.id ?? ''),
      payment: String(body.data.payment ?? ''),
      amount: Number(body.data.amount),
      reference: String(body.data.reference ?? ''),
      status: String(body.data.status ?? ''),
    });
  }

  async createPayout({
    account,
    amount,
    reference,
    idempotencyKey,
  }: {
    account: string;
    amount: number;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderPayout>> {
    const body = await this.post<Partial<ProviderPayout>>('/payouts', { account, amount, reference }, idempotencyKey);
    if (body.isFailure()) return body;
    return Result.ok({
      id: String(body.data.id ?? ''),
      account: String(body.data.account ?? ''),
      amount: Number(body.data.amount),
      reference: String(body.data.reference ?? ''),
      status: String(body.data.status ?? ''),
    });
  }

  async transactionsOn({ day }: { day: string }): Promise<IResult<ProviderTransaction[]>> {
    const body = await this.get<Partial<ProviderTransaction>[]>(`/transactions?date=${encodeURIComponent(day)}`);
    if (body.isFailure()) return body;
    if (!Array.isArray(body.data)) return Result.fail(new PaymentProviderUnavailable('The provider sent no list'));
    return Result.ok(
      body.data.map(transaction => ({
        id: String(transaction.id ?? ''),
        type: String(transaction.type ?? ''),
        amount: Number(transaction.amount),
        reference: String(transaction.reference ?? ''),
        object: String(transaction.object ?? ''),
        at: String(transaction.at ?? ''),
      })),
    );
  }

  private async get<T>(path: string): Promise<IResult<T>> {
    try {
      const response = await fetch(`${this.url.replace(/\/+$/, '')}${path}`, {
        headers: { authorization: `Bearer ${this.key}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) return Result.fail(new PaymentProviderUnavailable(`The provider answered ${response.status}`));
      return Result.ok((await response.json()) as T);
    } catch {
      return Result.fail(new PaymentProviderUnavailable());
    }
  }

  private async post<T>(path: string, payload: unknown, idempotencyKey: string): Promise<IResult<T>> {
    try {
      const response = await fetch(`${this.url.replace(/\/+$/, '')}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.key}`,
          'idempotency-key': idempotencyKey,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) return Result.fail(new PaymentProviderUnavailable(`The provider answered ${response.status}`));
      return Result.ok((await response.json()) as T);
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

  async createPayment(): Promise<IResult<ProviderPayment>> {
    return Result.fail(new PaymentProviderUnavailable('No payment provider is configured'));
  }

  async createRefund(): Promise<IResult<ProviderRefund>> {
    return Result.fail(new PaymentProviderUnavailable('No payment provider is configured'));
  }

  async createPayout(): Promise<IResult<ProviderPayout>> {
    return Result.fail(new PaymentProviderUnavailable('No payment provider is configured'));
  }

  async transactionsOn(): Promise<IResult<ProviderTransaction[]>> {
    return Result.fail(new PaymentProviderUnavailable('No payment provider is configured'));
  }
}
