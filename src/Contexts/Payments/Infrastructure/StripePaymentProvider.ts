import { IResult, Result } from '@Architecture/Domain';

import {
  IPaymentProvider,
  ProviderPayoutSession,
  ProviderAccount,
  ProviderCardCheck,
  ProviderDepositHold,
  ProviderPayment,
  ProviderPayout,
  ProviderRefund,
  ProviderSubscription,
  ProviderTransaction,
} from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { PaymentProviderUnavailable } from '@Contexts/Payments/Application/PaymentExceptions';
import { amount, child, StripeApi, StripeObject, text } from '@Contexts/Payments/Infrastructure/StripeApi';

export interface StripePaymentProviderOptions {
  /** Where Stripe Checkout sends the traveller back, paid or not: `{reference}` is the booking's id. */
  checkoutReturnUrl: string;
  /** Where Stripe Checkout sends the traveller back once their card is verified, or not: `{path}` is the path they asked for (the free-hosting storm). */
  cardCheckReturnUrl: string;
  /** Where Stripe's onboarding sends a host back when they finish, and when the link expired: the site's Payouts page. */
  onboardingReturnUrl: string;
  /**
   * The platform's publishable key (`pk_…`), with which the Payouts page loads Stripe's embedded components; without it, the page
   * sends the host to the onboarding link instead (the payouts-page storm).
   */
  publishableKey?: string;
  /** The published fee of a card payment: a share of the amount, in percent, and a fixed part in minor units (feature 90). */
  feePercent: number;
  feeFixed: number;
  /**
   * The machine's time, as Stripe counts it: a booking's Checkout page expires an hour after it was opened, so that a payment left
   * there fails within the hour (`checkout.session.expired`) and the booking's lapse it held resumes (ADR 34). Not Akoste's clock,
   * which an offset moves: Stripe refuses an expiry outside its own next 24 hours. Without it, Stripe's default of 24 hours holds.
   */
  machineClock?: () => Date;
  /**
   * Where the expiry each Checkout Session key was first asked with is kept (ADR 199, ADR 219): shared by every copy of the API, so
   * that a request made again on another copy carries the same parameters. Without it, the process's memory keeps them.
   */
  checkoutExpiries?: CheckoutExpiries;
}

/** How long a booking's Checkout page stays open: Stripe takes 30 minutes to 24 hours. */
const CHECKOUT_TTL_SECONDS = 3600;

/** How long Stripe keeps what it did under an idempotency key: past it, a key is new to Stripe, and its expiry may be chosen again. */
const IDEMPOTENCY_KEY_SECONDS = 24 * 3600;

/**
 * Stripe Connect as Akoste's payment provider (docs/brief.md §4.7, ADR 31). Stripe holds the money, Akoste never does (brief §4.7):
 * - a host's payout account is an Express connected account, onboarded on Stripe's own pages;
 * - a payment is a Checkout Session, whose id is the provider's payment id and whose page is the one to pay on;
 * - a refund is a Refund of the session's PaymentIntent, a payout a Transfer to the host's connected account;
 * - a monthly donation is a Checkout Session in subscription mode, whose Subscription carries the reference (ADR 139);
 * - a card check is a Checkout Session in setup mode: the card is verified, with 3-D Secure where its bank asks, and never charged
 *   (the free-hosting storm);
 * - a deposit is a PaymentIntent captured by hand, on the card of the traveller's card check, held off session, let go of by its
 *   cancellation and taken by its capture (the event-venues storm).
 * Every answer is handed on in Akoste's words for the aggregates to check: a request Stripe accepted is `pending` (a payment
 * `requires_payment`) until a webhook says how it ended, as with every provider.
 */
export class StripePaymentProvider implements IPaymentProvider {
  /**
   * The expiry each Checkout Session key was first asked with, in Stripe's seconds (ADR 199): a request made again under its key carries
   * the same parameters, so that Stripe answers it with the session it opened, never with an `idempotency_error` the key's walk would
   * answer with a second session. Kept while Stripe keeps the key.
   */
  readonly #checkoutExpiries: CheckoutExpiries;

  constructor(
    private readonly stripe: StripeApi,
    private readonly options: StripePaymentProviderOptions,
  ) {
    this.#checkoutExpiries = options.checkoutExpiries ?? new CheckoutExpiriesInMemory();
  }

  async openAccount({
    reference,
    idempotencyKey,
  }: {
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderAccount>> {
    const account = await this.stripe.post(
      '/v1/accounts',
      {
        type: 'express',
        // Stripe opens an account with `transfers` alone only for a platform it approved for it: `card_payments` is asked beside it,
        // though the account never takes a payment itself (ADR 152).
        capabilities: { transfers: { requested: true }, card_payments: { requested: true } },
        metadata: { reference },
      },
      idempotencyKey,
    );
    if (account.isFailure()) return Result.fail(account.error);
    const id = text(account.data, 'id');
    if (!id) return Result.fail(new PaymentProviderUnavailable('Stripe answered an account with no id'));

    const link = await this.onboardingLink({ account: id });
    if (link.isFailure()) return Result.fail(link.error);

    return Result.ok({ id, status: accountStatus(account.data), onboardingUrl: link.data });
  }

  /** An Account Link of the account's onboarding: single-use and alive a few minutes, so one is asked each time the host needs it. */
  async onboardingLink({ account }: { account: string }): Promise<IResult<string>> {
    const link = await this.stripe.post('/v1/account_links', {
      account,
      type: 'account_onboarding',
      refresh_url: this.options.onboardingReturnUrl,
      return_url: this.options.onboardingReturnUrl,
    });
    if (link.isFailure()) return Result.fail(link.error);
    const url = text(link.data, 'url');
    if (!url) return Result.fail(new PaymentProviderUnavailable('Stripe answered an onboarding link with no url'));
    return Result.ok(url);
  }

  /**
   * An Account Session of the host's account, for the Payouts page's embedded components: onboarding, the account's management (its
   * bank account included), its payouts to the bank and Stripe's notices. Its client secret serves once and expires soon, so one is
   * asked at each page. Should Stripe refuse the full set, the onboarding alone is asked, which every connected account takes;
   * without a publishable key the page cannot load the components, and the host is given the onboarding link.
   */
  async payoutSession({ account }: { account: string }): Promise<IResult<ProviderPayoutSession>> {
    const publishableKey = this.options.publishableKey;
    if (!publishableKey) {
      const link = await this.onboardingLink({ account });
      return link.isFailure() ? Result.fail(link.error) : Result.ok({ kind: 'link', url: link.data });
    }

    let session = await this.stripe.post('/v1/account_sessions', { account, components: PAYOUT_COMPONENTS });
    if (session.isFailure()) {
      session = await this.stripe.post('/v1/account_sessions', {
        account,
        components: { account_onboarding: PAYOUT_COMPONENTS.account_onboarding },
      });
    }
    if (session.isFailure()) return Result.fail(session.error);

    const clientSecret = text(session.data, 'client_secret');
    const expiresAt = amount(session.data, 'expires_at');
    if (!clientSecret || expiresAt === undefined) {
      return Result.fail(new PaymentProviderUnavailable('Stripe answered an account session with no client secret'));
    }
    const enabled = child(session.data, 'components');
    const components = Object.keys(enabled).filter(name => child(enabled, name).enabled === true);
    return Result.ok({
      kind: 'embedded',
      publishableKey,
      clientSecret,
      expiresAt: new Date(expiresAt * 1000).toISOString(),
      components,
    });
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
              product_data: { name: `Akoste ${reference}` },
            },
          },
        ],
        client_reference_id: reference,
        metadata: { reference },
        // The charge inherits the PaymentIntent's transfer group: the booking it is of, which reconciliation reads (ADR 41).
        payment_intent_data: { metadata: { reference }, transfer_group: reference },
        success_url: returnUrl,
        cancel_url: returnUrl,
        ...(this.options.machineClock
          ? { expires_at: await this.#checkoutExpiries.keep(idempotencyKey, this.options.machineClock()) }
          : {}),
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

  async createSubscription({
    amount: monthly,
    currency,
    reference,
    idempotencyKey,
  }: {
    amount: number;
    currency: string;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderSubscription>> {
    const returnUrl = this.options.checkoutReturnUrl.replace('{reference}', encodeURIComponent(reference));
    const session = await this.stripe.post(
      '/v1/checkout/sessions',
      {
        mode: 'subscription',
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: currency.toLowerCase(),
              unit_amount: monthly,
              recurring: { interval: 'month' },
              product_data: { name: 'Akoste monthly donation' },
            },
          },
        ],
        client_reference_id: reference,
        metadata: { reference },
        // The Subscription keeps the reference, and its invoices and its end say it back (ADR 139).
        subscription_data: { metadata: { reference } },
        success_url: returnUrl,
        cancel_url: returnUrl,
      },
      idempotencyKey,
    );
    if (session.isFailure()) return Result.fail(session.error);
    return Result.ok({
      id: text(session.data, 'id') as string,
      status: text(session.data, 'status') ?? 'unknown',
      payUrl: text(session.data, 'url') as string,
    });
  }

  async createCardCheck({
    reference,
    idempotencyKey,
    returnPath,
  }: {
    reference: string;
    idempotencyKey: string;
    returnPath: string;
  }): Promise<IResult<ProviderCardCheck>> {
    const returnUrl = this.options.cardCheckReturnUrl.replace('{path}', returnPath);
    const session = await this.stripe.post(
      '/v1/checkout/sessions',
      {
        mode: 'setup',
        currency: 'eur',
        payment_method_types: ['card'],
        // The card is kept on a customer of its own, so that an event venue's deposit can be held on it later (the event-venues storm).
        customer_creation: 'always',
        client_reference_id: reference,
        metadata: { reference },
        setup_intent_data: { metadata: { reference } },
        success_url: returnUrl,
        cancel_url: returnUrl,
      },
      idempotencyKey,
    );
    if (session.isFailure()) return Result.fail(session.error);
    return Result.ok({
      id: text(session.data, 'id') as string,
      status: text(session.data, 'status') ?? 'unknown',
      checkUrl: text(session.data, 'url') as string,
    });
  }

  async changeSubscriptionAmount({
    subscription,
    amount: monthly,
    currency,
    idempotencyKey,
  }: {
    subscription: string;
    amount: number;
    currency: string;
    idempotencyKey: string;
  }): Promise<IResult<undefined>> {
    const id = await this.#subscriptionOf(subscription);
    if (id.isFailure()) return Result.fail(id.error);
    if (id.data === undefined) {
      return Result.fail(new PaymentProviderUnavailable('The subscription has no first month paid at Stripe yet'));
    }
    const current = await this.stripe.get(`/v1/subscriptions/${encodeURIComponent(id.data)}`);
    if (current.isFailure()) return Result.fail(current.error);
    const items = child(current.data, 'items').data;
    const item = Array.isArray(items) ? (items[0] as StripeObject | undefined) : undefined;
    const itemId = item ? text(item, 'id') : undefined;
    const product = item ? text(child(item, 'price'), 'product') : undefined;
    if (!itemId || !product)
      return Result.fail(new PaymentProviderUnavailable('Stripe answered a subscription with no item'));

    // The new amount is the next month's: nothing of the month already paid is prorated (ADR 139).
    const updated = await this.stripe.post(
      `/v1/subscriptions/${encodeURIComponent(id.data)}`,
      {
        items: [
          {
            id: itemId,
            price_data: {
              currency: currency.toLowerCase(),
              product,
              unit_amount: monthly,
              recurring: { interval: 'month' },
            },
          },
        ],
        proration_behavior: 'none',
      },
      idempotencyKey,
    );
    return updated.isFailure() ? Result.fail(updated.error) : Result.ok(undefined);
  }

  async endSubscription({
    subscription,
    idempotencyKey,
  }: {
    subscription: string;
    idempotencyKey: string;
  }): Promise<IResult<undefined>> {
    if (subscription.startsWith('cs_')) {
      // A page whose first month is not paid is closed; one that was paid names the subscription to end.
      const session = await this.stripe.get(`/v1/checkout/sessions/${encodeURIComponent(subscription)}`);
      if (session.isFailure()) return Result.fail(session.error);
      if (text(session.data, 'status') === 'open') {
        const expired = await this.stripe.post(
          `/v1/checkout/sessions/${encodeURIComponent(subscription)}/expire`,
          {},
          idempotencyKey,
        );
        return expired.isFailure() ? Result.fail(expired.error) : Result.ok(undefined);
      }
      const paid = text(session.data, 'subscription');
      return paid ? this.#cancelAtPeriodEnd(paid, idempotencyKey) : Result.ok(undefined);
    }
    return this.#cancelAtPeriodEnd(subscription, idempotencyKey);
  }

  /** No month is taken after the one already paid, and none is refunded: Stripe ends the subscription when that month ends. */
  async #cancelAtPeriodEnd(subscription: string, idempotencyKey: string): Promise<IResult<undefined>> {
    const cancelled = await this.stripe.post(
      `/v1/subscriptions/${encodeURIComponent(subscription)}`,
      { cancel_at_period_end: true },
      idempotencyKey,
    );
    return cancelled.isFailure() ? Result.fail(cancelled.error) : Result.ok(undefined);
  }

  /** The Subscription an id names: itself, or the one a Checkout Session opened once paid; undefined when none was opened yet. */
  async #subscriptionOf(id: string): Promise<IResult<string | undefined>> {
    if (!id.startsWith('cs_')) return Result.ok(id);
    const session = await this.stripe.get(`/v1/checkout/sessions/${encodeURIComponent(id)}`);
    if (session.isFailure()) return Result.fail(session.error);
    return Result.ok(text(session.data, 'subscription'));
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

  async holdDeposit({
    cardCheck,
    amount: held,
    currency,
    reference,
    idempotencyKey,
  }: {
    cardCheck: string;
    amount: number;
    currency: string;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderDepositHold>> {
    // The card is the one the setup-mode Checkout Session verified, on the customer it was kept on.
    const session = await this.stripe.get(`/v1/checkout/sessions/${encodeURIComponent(cardCheck)}`, {
      expand: ['setup_intent'],
    });
    if (session.isFailure()) return Result.fail(session.error);
    const customer = text(session.data, 'customer');
    const paymentMethod = text(child(session.data, 'setup_intent'), 'payment_method');
    if (!customer || !paymentMethod) {
      return Result.ok({ id: '', amount: held, currency, reference, status: 'failed', reason: 'no card kept' });
    }

    const intent = await this.stripe.post(
      '/v1/payment_intents',
      {
        amount: held,
        currency: currency.toLowerCase(),
        customer,
        payment_method: paymentMethod,
        capture_method: 'manual',
        confirm: true,
        off_session: true,
        metadata: { reference },
      },
      idempotencyKey,
    );
    // A card the bank refuses is an answer, not a silence: Stripe says it with a card error, and no hold is made.
    if (intent.isFailure()) {
      const declined = /card|declin|insufficient|authentication/i.test(intent.error.message);
      if (!declined) return Result.fail(intent.error);
      return Result.ok({ id: '', amount: held, currency, reference, status: 'failed', reason: intent.error.message });
    }
    const status = text(intent.data, 'status');
    return Result.ok({
      id: text(intent.data, 'id') as string,
      amount: amount(intent.data, 'amount') as number,
      currency: (text(intent.data, 'currency') ?? currency).toUpperCase(),
      reference: text(child(intent.data, 'metadata'), 'reference') as string,
      status: status === 'requires_capture' ? 'held' : 'failed',
      ...(status !== 'requires_capture' && { reason: status ?? 'unknown' }),
    });
  }

  async releaseDeposit({
    hold,
    idempotencyKey,
  }: {
    hold: string;
    idempotencyKey: string;
  }): Promise<IResult<undefined>> {
    const cancelled = await this.stripe.post(
      `/v1/payment_intents/${encodeURIComponent(hold)}/cancel`,
      {},
      idempotencyKey,
    );
    return cancelled.isFailure() ? Result.fail(cancelled.error) : Result.ok();
  }

  async captureDeposit({
    hold,
    amount: taken,
    idempotencyKey,
  }: {
    hold: string;
    amount: number;
    currency: string;
    idempotencyKey: string;
  }): Promise<IResult<undefined>> {
    const captured = await this.stripe.post(
      `/v1/payment_intents/${encodeURIComponent(hold)}/capture`,
      { amount_to_capture: taken },
      idempotencyKey,
    );
    return captured.isFailure() ? Result.fail(captured.error) : Result.ok();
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
        // A dispute names its charge, which alone carries the booking, and a month of a monthly donation is charged by an invoice,
        // whose subscription alone carries the pledge (ADR 139): read it, the two cases worth a second request.
        const disputed =
          text(source, 'object') === 'dispute' && text(source, 'charge')
            ? await this.stripe.get(`/v1/charges/${encodeURIComponent(text(source, 'charge') as string)}`)
            : undefined;
        if (disputed?.isFailure()) return Result.fail(disputed.error);
        const invoiced =
          text(source, 'object') === 'charge' &&
          !text(child(source, 'metadata'), 'reference') &&
          !text(source, 'transfer_group') &&
          text(source, 'invoice')
            ? await this.stripe.get(`/v1/invoices/${encodeURIComponent(text(source, 'invoice') as string)}`)
            : undefined;
        if (invoiced?.isFailure()) return Result.fail(invoiced.error);
        transactions.push(...movementsOf(entry, disputed?.data, invoiced?.data));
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

/**
 * The embedded components the Payouts page shows (the payouts-page storm): the onboarding, the account's management with its bank
 * account, its payouts to the bank, and Stripe's notices. Stripe asks the host to sign in to it where a component needs it.
 */
const PAYOUT_COMPONENTS = {
  account_onboarding: { enabled: true, features: { external_account_collection: true } },
  account_management: { enabled: true, features: { external_account_collection: true } },
  payouts: { enabled: true },
  notification_banner: { enabled: true, features: { external_account_collection: true } },
};

/**
 * A connected account in Akoste's words: enabled once it may be paid out, disabled when Stripe disabled it, pending otherwise.
 * The account never takes a payment itself, whatever capabilities it was opened with (`card_payments` is asked beside `transfers`
 * only because Stripe asks it, ADR 152), so `charges_enabled` says nothing of it: what says it may be paid out is its `transfers`
 * capability active and its payouts enabled (ADR 147).
 */
export function accountStatus(account: StripeObject): 'pending' | 'enabled' | 'disabled' {
  if (text(child(account, 'capabilities'), 'transfers') === 'active' && account.payouts_enabled === true)
    return 'enabled';
  const disabledReason = text(child(account, 'requirements'), 'disabled_reason');
  if (disabledReason && disabledReason.startsWith('rejected')) return 'disabled';
  return 'pending';
}

/**
 * A balance transaction as the movements reconciliation compares (ADR 41): a charge and its fee, a refund, a payout to a host (a
 * transfer), a dispute; each matched by the booking its source carries, in `metadata.reference` or as its transfer group (a
 * dispute's, by its charge's; a month of a monthly donation's, by its invoice's subscription, ADR 139). Anything else is not followed.
 */
export function movementsOf(
  entry: StripeObject,
  disputedCharge?: StripeObject,
  invoice?: StripeObject,
): ProviderTransaction[] {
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
      const reference =
        referenceOf(source) ??
        (invoice ? text(child(child(invoice, 'subscription_details'), 'metadata'), 'reference') : undefined);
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

/**
 * The expiry of the Checkout Session asked under a key: chosen at its first asking, the same at every asking after while that session
 * is open (ADR 199). Once it has expired nobody can pay on it, and the key is asked with a new expiry, which Stripe answers with an
 * `idempotency_error` and the key's walk with a new session: the only one open. Kept while Stripe keeps the key.
 */
export interface CheckoutExpiries {
  /** The expiry, in Stripe's seconds, of the session asked under `key` at `now`. */
  keep(key: string, now: Date): Promise<number>;
}

/** How long a booking's Checkout page stays open, and how long Stripe keeps a key, for the stores of the expiries. */
export const CHECKOUT_EXPIRY = { ttlSeconds: CHECKOUT_TTL_SECONDS, keySeconds: IDEMPOTENCY_KEY_SECONDS };

/** The expiries kept in the process's memory: for one process alone, as a test runs it. */
export class CheckoutExpiriesInMemory implements CheckoutExpiries {
  readonly #kept = new Map<string, number>();

  async keep(key: string, now: Date): Promise<number> {
    const seconds = Math.floor(now.getTime() / 1000);
    for (const [held, expiresAt] of this.#kept) {
      if (expiresAt - CHECKOUT_TTL_SECONDS + IDEMPOTENCY_KEY_SECONDS <= seconds) this.#kept.delete(held);
    }
    const kept = this.#kept.get(key);
    if (kept !== undefined && kept > seconds) return kept;
    const expiresAt = seconds + CHECKOUT_TTL_SECONDS;
    this.#kept.set(key, expiresAt);
    return expiresAt;
  }
}
