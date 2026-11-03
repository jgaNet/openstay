import { Module } from '@Architecture/Application';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';
import {
  BookingCancelledIntegrationEvent,
  BookingConfirmedIntegrationEvent,
  BookingLapsedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { accountRoles } from '@Contexts/Accounts/module.local';
import { ApplyProviderEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';
import { ApplyProviderEventCommandHandler } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventCommandHandler';
import { ApplyPaymentEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyPaymentEvent/ApplyPaymentEventCommandEvent';
import { ApplyPaymentEventCommandHandler } from '@Contexts/Payments/Application/Commands/ApplyPaymentEvent/ApplyPaymentEventCommandHandler';
import { OpenPayoutAccountCommandEvent } from '@Contexts/Payments/Application/Commands/OpenPayoutAccount/OpenPayoutAccountCommandEvent';
import { OpenPayoutAccountCommandHandler } from '@Contexts/Payments/Application/Commands/OpenPayoutAccount/OpenPayoutAccountCommandHandler';
import { PayBookingCommandEvent } from '@Contexts/Payments/Application/Commands/PayBooking/PayBookingCommandEvent';
import { PayBookingCommandHandler } from '@Contexts/Payments/Application/Commands/PayBooking/PayBookingCommandHandler';
import { MarkBookingCancelledHandler } from '@Contexts/Payments/Application/Events/MarkBookingCancelledHandler';
import { MarkBookingLapsedHandler } from '@Contexts/Payments/Application/Events/MarkBookingLapsedHandler';
import { OpenPaymentDueHandler } from '@Contexts/Payments/Application/Events/OpenPaymentDueHandler';
import { PublishBookingPaidHandler } from '@Contexts/Payments/Application/Events/PublishBookingPaidHandler';
import { GetPayoutAccountQueryHandler } from '@Contexts/Payments/Application/Queries/GetPayoutAccount/GetPayoutAccountQueryHandler';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { RequestRefundsSweep } from '@Contexts/Payments/Application/Sweeps/RequestRefundsSweep';
import { PaymentSucceededEvent } from '@Contexts/Payments/Domain/Payment/Events/PaymentEvents';
import { AccountsHosts } from '@Contexts/Payments/Infrastructure/AccountsHosts';
import {
  HttpPaymentProvider,
  UnconfiguredPaymentProvider,
} from '@Contexts/Payments/Infrastructure/HttpPaymentProvider';
import { SqlitePayments } from '@Contexts/Payments/Infrastructure/SqlitePayments';
import { SqlitePayoutAccounts } from '@Contexts/Payments/Infrastructure/SqlitePayoutAccounts';
import { SqliteProviderEvents } from '@Contexts/Payments/Infrastructure/SqliteProviderEvents';

/** The payments of the bookings, read by Booking through its own port (ADR 32). Made here, so that Booking's wiring can give it to its adapter. */
export const paymentStatuses = new SqlitePayments(SqliteDatabase.shared);

/**
 * The Payments context (ADR 30, ADR 31, ADR 32): money through the payment provider, which it believes and nobody else. A host's
 * payout account, opened with the provider and enabled or disabled only by the provider's word; and a booking's payment, owed from the
 * moment the booking is confirmed, paid through the provider, and paid only when the provider says so.
 *
 * The module is made by the composition root, which reads PAYMENT_PROVIDER_URL and PAYMENT_PROVIDER_KEY and gives them here. Without a
 * provider the module is the same and what needs the provider is refused.
 */
export function createPaymentsModule({
  providerUrl,
  providerKey = '',
}: {
  providerUrl?: string;
  providerKey?: string;
}): Module {
  const accounts = new SqlitePayoutAccounts(SqliteDatabase.shared);
  const hosts = new AccountsHosts(accountRoles);
  const providerEvents = new SqliteProviderEvents(SqliteDatabase.shared);
  const provider = paymentProvider({ providerUrl, providerKey });

  return new Module({
    name: 'Payments',
    commands: [
      {
        event: OpenPayoutAccountCommandEvent,
        handlers: [new OpenPayoutAccountCommandHandler(accounts, hosts, provider)],
      },
      {
        event: ApplyProviderEventEventCommandEvent,
        handlers: [new ApplyProviderEventCommandHandler(accounts, providerEvents)],
      },
      {
        event: ApplyPaymentEventCommandEvent,
        handlers: [new ApplyPaymentEventCommandHandler(paymentStatuses, providerEvents)],
      },
      {
        event: PayBookingCommandEvent,
        handlers: [new PayBookingCommandHandler(paymentStatuses, provider)],
      },
    ],
    // A booking confirmed at once, or accepted by its host, owes its total from its traveller (ADR 32). A booking that lapsed takes no
    // payment, and a payment that comes in for it is refunded (ADR 34). A booking cancelled takes none either, and refunds what its
    // cancellation says is refundable (ADR 35).
    integrationEvents: [
      { event: BookingConfirmedIntegrationEvent, handlers: [new OpenPaymentDueHandler(paymentStatuses)] },
      { event: BookingLapsedIntegrationEvent, handlers: [new MarkBookingLapsedHandler(paymentStatuses)] },
      { event: BookingCancelledIntegrationEvent, handlers: [new MarkBookingCancelledHandler(paymentStatuses)] },
    ],
    // A payment the provider confirmed tells Booking the booking is paid, in the same transaction's outbox (ADR 32).
    domainEvents: [{ event: PaymentSucceededEvent, handlers: [new PublishBookingPaidHandler()] }],
    queries: [new GetPayoutAccountQueryHandler(accounts)],
  });
}

/**
 * The sweep that asks the provider for the refunds owed, until it accepts them (ADR 34). Made here with the provider the module is
 * given, and run by the composition root on the jobs timer.
 */
export function createRequestRefundsSweep({
  providerUrl,
  providerKey = '',
}: {
  providerUrl?: string;
  providerKey?: string;
}): RequestRefundsSweep {
  return new RequestRefundsSweep(paymentStatuses, paymentProvider({ providerUrl, providerKey }));
}

/** The provider at PAYMENT_PROVIDER_URL, or the one that refuses everything when none is configured (ADR 31). */
function paymentProvider({
  providerUrl,
  providerKey,
}: {
  providerUrl?: string;
  providerKey: string;
}): IPaymentProvider {
  return providerUrl === undefined
    ? new UnconfiguredPaymentProvider()
    : new HttpPaymentProvider(providerUrl, providerKey);
}
