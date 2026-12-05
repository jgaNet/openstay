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
import { amount, child, StripeApi, StripeObject, text } from '@Contexts/Payments/Infrastructure/StripeApi';

export interface StripePaymentProviderOptions {
  /** Where Stripe Checkout sends the traveller back, paid or not: `{reference}` is the booking's id. */
  checkoutReturnUrl: string;
  /** Where Stripe's onboarding sends a host back when they finish, and when the link expired. */
  onboardingReturnUrl: string;
  /** The published fee of a card payment: a share of the amount, in percent, and a fixed part in minor units (feature 90). */
  feePercent: number;
  feeFixed: number;
}

/**
 * Stripe Connect as OpenStay's payment provider (docs/brief.md §4.7, ADR 31). Stripe holds the money, OpenStay never does (brief §4.7):
 * - a host's payout account is an Express connected account, onboarded on Stripe's own pages;
 * - a payment is a Checkout Session, whose id is the provider's payment id and whose page is the one to pay on;
 * - a refund is a Refund of the session's PaymentIntent, a payout a Transfer to the host's connected account.
 * Every answer is handed on in OpenStay's words for the aggregates to check: a request Stripe accepted is `pending` (a payment
 * `requires_payment`) until a webhook says how it ended, as with every provider.
 */
export class StripePaymentProvider implements IPaymentProvider {
  constructor(
    private readonly stripe: StripeApi,
    private readonly options: StripePaymentProviderOptions,
  ) {}

  async openAccount({
    reference,
    idempotencyKey,
  }: {
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderAccount>> {
    const account = await this.stripe.post(
      '/v1/accounts',
      { type: 'express', capabilities: { transfers: { requested: true } }, metadata: { reference } },
      idempotencyKey,
    );
    if (account.isFailure()) return Result.fail(account.error);
    const id = text(account.data, 'id');
    if (!id) return Result.fail(new PaymentProviderUnavailable('Stripe answered an account with no id'));

    const link = await this.stripe.post('/v1/account_links', {
      account: id,
      type: 'account_onboarding',
      refresh_url: this.options.onboardingReturnUrl,
      return_url: this.options.onboardingReturnUrl,
    });
    if (link.isFailure()) return Result.fail(link.error);
    const url = text(link.data, 'url');
    if (!url) return Result.fail(new PaymentProviderUnavailable('Stripe answered an onboarding link with no url'));

    return Result.ok({ id, status: accountStatus(account.data), onboardingUrl: url });
  }

  async createPayment({
    amount: owed,
    currency,
    reference,
    idempotencyKey,
  }: {
    amount: number;
    currency: string;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderPayment>> {
    const returnUrl = this.options.checkoutReturnUrl.replace('{reference}', encodeURIComponent(reference));
    const session = await this.stripe.post(
      '/v1/checkout/sessions',
      {
        mode: 'payment',
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: currency.toLowerCase(),
              unit_amount: owed,
              product_data: { name: `OpenStay ${reference}` },
            },
          },
        ],
        client_reference_id: reference,
        metadata: { reference },
        // The charge inherits the PaymentIntent's transfer group: the booking it is of, which reconciliation reads (ADR 41).
        payment_intent_data: { metadata: { reference }, transfer_group: reference },
        success_url: returnUrl,
        cancel_url: returnUrl,
      },
      idempotencyKey,
    );
    if (session.isFailure()) return Result.fail(session.error);

    const status = text(session.data, 'status');
    return Result.ok({
      id: text(session.data, 'id') as string,
      amount: amount(session.data, 'amount_total') as number,
      currency: (text(session.data, 'currency') ?? currency).toUpperCase(),
      reference: text(child(session.data, 'metadata'), 'reference') as string,
      // An open session waits for the traveller to pay on its page.
      status: status === 'open' ? 'requires_payment' : (status ?? 'unknown'),
      payUrl: text(session.data, 'url') as string,
    });
  }

  async refund({
    payment,
    amount: owed,
    reference,
    idempotencyKey,
  }: {
    payment: string;
    amount: number;
    currency: string;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderRefund>> {
    // The provider's payment is the Checkout Session; what is refunded is the PaymentIntent it was paid with.
    const session = await this.stripe.get(`/v1/checkout/sessions/${encodeURIComponent(payment)}`);
    if (session.isFailure()) return Result.fail(session.error);
    const paymentIntent = text(session.data, 'payment_intent');
    if (!paymentIntent) return Result.fail(new PaymentProviderUnavailable('the Checkout Session was never paid'));

    const refund = await this.stripe.post(
      '/v1/refunds',
      // The session's id rides along, so that the refund's webhook names the payment it is of.
      { payment_intent: paymentIntent, amount: owed, metadata: { reference, payment } },
      idempotencyKey,
    );
    if (refund.isFailure()) return Result.fail(refund.error);

    const status = text(refund.data, 'status');
    return Result.ok({
      id: text(refund.data, 'id') as string,
      payment,
      amount: amount(refund.data, 'amount') as number,
      currency: (text(refund.data, 'currency') ?? '').toUpperCase(),
      reference: text(child(refund.data, 'metadata'), 'reference') as string,
      // Accepted, whether Stripe already made it or not: the refund's webhook is the word that it was made.
      status:
        status === 'pending' || status === 'succeeded' || status === 'requires_action'
          ? 'pending'
          : (status ?? 'unknown'),
    });
  }

  async payout({
    account,
    amount: owed,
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
    const transfer = await this.stripe.post(
      '/v1/transfers',
      {
        amount: owed,
        currency: currency.toLowerCase(),
        destination: account,
        transfer_group: reference,
        // The booking's charge, when there is one: the transfer then waits for that money to be available instead of failing.
        source_transaction: await this.#chargeOf(reference),
        metadata: { reference },
      },
      idempotencyKey,
    );
    if (transfer.isFailure()) return Result.fail(transfer.error);

    return Result.ok({
      id: text(transfer.data, 'id') as string,
      account: text(transfer.data, 'destination') as string,
      amount: amount(transfer.data, 'amount') as number,
      currency: (text(transfer.data, 'currency') ?? currency).toUpperCase(),
      reference: text(child(transfer.data, 'metadata'), 'reference') as string,
      // A transfer is made or refused at once; it is pending until its webhook says it was made, as with every provider.
      status: 'pending',
    });
  }

  async fee({ amount: paid }: { amount: number; currency: string }): Promise<IResult<number>> {
    // Stripe publishes its schedule but answers no fee before a payment: the schedule is configured.
    return Result.ok(Math.round((paid * this.options.feePercent) / 100) + this.options.feeFixed);
  }

  async transactions({ date }: { date: string }): Promise<IResult<ProviderTransaction[]>> {
    const from = Math.floor(Date.parse(`${date}T00:00:00Z`) / 1000);
    const transactions: ProviderTransaction[] = [];
    let startingAfter: string | undefined;
    for (;;) {
      const page = await this.stripe.get('/v1/balance_transactions', {
        created: { gte: from, lt: from + 86400 },
        limit: 100,
        starting_after: startingAfter,
        expand: ['data.source'],
      });
      if (page.isFailure()) return Result.fail(page.error);
      const data = page.data.data;
      if (!Array.isArray(data)) return Result.fail(new PaymentProviderUnavailable('Stripe answered no transactions'));
      for (const entry of data as StripeObject[]) {
        const source = child(entry, 'source');
        // A dispute names its charge, which alone carries the booking: read it, the one case worth a second request.
        const disputed =
          text(source, 'object') === 'dispute' && text(source, 'charge')
            ? await this.stripe.get(`/v1/charges/${encodeURIComponent(text(source, 'charge') as string)}`)
            : undefined;
        if (disputed?.isFailure()) return Result.fail(disputed.error);
        transactions.push(...movementsOf(entry, disputed?.data));
      }
      if (page.data.has_more !== true || data.length === 0) break;
      startingAfter = text(data[data.length - 1], 'id');
    }
    return Result.ok(transactions);
  }

  /** The charge a booking was paid with, found by the reference its PaymentIntent carries; undefined when there is not exactly one. */
  async #chargeOf(reference: string): Promise<string | undefined> {
    const found = await this.stripe.get('/v1/payment_intents/search', {
      query: `metadata['reference']:'${reference.replace(/'/g, "\\'")}' AND status:'succeeded'`,
    });
    if (found.isFailure() || !Array.isArray(found.data.data) || found.data.data.length !== 1) return undefined;
    return text(found.data.data[0], 'latest_charge');
  }
}

/** A connected account in OpenStay's words: enabled once it may be paid out, disabled when Stripe disabled it, pending otherwise. */
export function accountStatus(account: StripeObject): 'pending' | 'enabled' | 'disabled' {
  if (account.charges_enabled === true && account.payouts_enabled === true) return 'enabled';
  const disabledReason = text(child(account, 'requirements'), 'disabled_reason');
  if (disabledReason && disabledReason.startsWith('rejected')) return 'disabled';
  return 'pending';
}

/**
 * A balance transaction as the movements reconciliation compares (ADR 41): a charge and its fee, a refund, a payout to a host (a
 * transfer), a dispute; each matched by the booking its source carries, in `metadata.reference` or as its transfer group (a
 * dispute's, by its charge's). Anything else is not followed.
 */
export function movementsOf(entry: StripeObject, disputedCharge?: StripeObject): ProviderTransaction[] {
  const source = child(entry, 'source');
  const at = new Date((amount(entry, 'created') ?? 0) * 1000).toISOString();
  const currency = (text(entry, 'currency') ?? 'eur').toUpperCase();
  const base = { currency, at, object: text(source, 'id') ?? text(entry, 'source') ?? '' };
  const id = text(entry, 'id') ?? '';
  const gross = amount(entry, 'amount') ?? 0;
  const fee = amount(entry, 'fee') ?? 0;
  const referenceOf = (object: StripeObject) =>
    text(child(object, 'metadata'), 'reference') ?? text(object, 'transfer_group');

  switch (text(entry, 'type')) {
    case 'charge':
    case 'payment': {
      const reference = referenceOf(source);
      if (!reference) return [];
      const movements: ProviderTransaction[] = [{ ...base, id, type: 'charge', amount: gross, reference }];
      if (fee > 0) movements.push({ ...base, id: `${id}:fee`, type: 'fee', amount: -fee, reference });
      return movements;
    }
    case 'refund':
    case 'payment_refund': {
      const reference = referenceOf(source);
      return reference ? [{ ...base, id, type: 'refund', amount: gross, reference }] : [];
    }
    case 'transfer': {
      const reference = referenceOf(source);
      return reference ? [{ ...base, id, type: 'payout', amount: gross, reference }] : [];
    }
    case 'adjustment': {
      if (text(source, 'object') !== 'dispute' || !disputedCharge) return [];
      const reference = referenceOf(disputedCharge);
      return reference ? [{ ...base, id, type: 'dispute', amount: gross, reference }] : [];
    }
    default:
      return [];
  }
}
