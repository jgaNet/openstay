import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';
import {
  BookingCancelledIntegrationEvent,
  BookingConfirmedIntegrationEvent,
  BookingDatesChangedIntegrationEvent,
  BookingLapsedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { accountAdministrators, accountRoles } from '@Contexts/Accounts/module.local';
import { actorsOfListings, termsOfListings } from '@Contexts/Listings/module.local';
import { ApplyProviderEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';
import { ApplyProviderEventCommandHandler } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventCommandHandler';
import { ApplyPayoutEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyPayoutEvent/ApplyPayoutEventCommandEvent';
import { ApplyPayoutEventCommandHandler } from '@Contexts/Payments/Application/Commands/ApplyPayoutEvent/ApplyPayoutEventCommandHandler';
import { ApplyPaymentEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyPaymentEvent/ApplyPaymentEventCommandEvent';
import { ApplyPaymentEventCommandHandler } from '@Contexts/Payments/Application/Commands/ApplyPaymentEvent/ApplyPaymentEventCommandHandler';
import { RefundBookingCommandEvent } from '@Contexts/Payments/Application/Commands/RefundBooking/RefundBookingCommandEvent';
import { RefundBookingCommandHandler } from '@Contexts/Payments/Application/Commands/RefundBooking/RefundBookingCommandHandler';
import { OpenPayoutAccountCommandEvent } from '@Contexts/Payments/Application/Commands/OpenPayoutAccount/OpenPayoutAccountCommandEvent';
import { OpenPayoutAccountCommandHandler } from '@Contexts/Payments/Application/Commands/OpenPayoutAccount/OpenPayoutAccountCommandHandler';
import { SetPayoutScheduleCommandEvent } from '@Contexts/Payments/Application/Commands/SetPayoutSchedule/SetPayoutScheduleCommandEvent';
import { SetPayoutScheduleCommandHandler } from '@Contexts/Payments/Application/Commands/SetPayoutSchedule/SetPayoutScheduleCommandHandler';
import { DeclarePaidDirectlyCommandEvent } from '@Contexts/Payments/Application/Commands/DeclarePaidDirectly/DeclarePaidDirectlyCommandEvent';
import { DeclarePaidDirectlyCommandHandler } from '@Contexts/Payments/Application/Commands/DeclarePaidDirectly/DeclarePaidDirectlyCommandHandler';
import { PayBookingCommandEvent } from '@Contexts/Payments/Application/Commands/PayBooking/PayBookingCommandEvent';
import { PayBookingCommandHandler } from '@Contexts/Payments/Application/Commands/PayBooking/PayBookingCommandHandler';
import { MarkBookingCancelledHandler } from '@Contexts/Payments/Application/Events/MarkBookingCancelledHandler';
import { MarkBookingLapsedHandler } from '@Contexts/Payments/Application/Events/MarkBookingLapsedHandler';
import { OpenPaymentDueHandler } from '@Contexts/Payments/Application/Events/OpenPaymentDueHandler';
import { PublishBookingDeclaredPaidHandler } from '@Contexts/Payments/Application/Events/PublishBookingDeclaredPaidHandler';
import { PublishBookingPaidHandler } from '@Contexts/Payments/Application/Events/PublishBookingPaidHandler';
import { GetBookingRefundsQueryHandler } from '@Contexts/Payments/Application/Queries/GetBookingRefunds/GetBookingRefundsQueryHandler';
import { GetMyPayoutsQueryHandler } from '@Contexts/Payments/Application/Queries/GetMyPayouts/GetMyPayoutsQueryHandler';
import { GetMyStatementQueryHandler } from '@Contexts/Payments/Application/Queries/GetMyStatement/GetMyStatementQueryHandler';
import { GetMyEarningsQueryHandler } from '@Contexts/Payments/Application/Queries/GetMyEarnings/GetMyEarningsQueryHandler';
import { GetTouristTaxCollectedQueryHandler } from '@Contexts/Payments/Application/Queries/GetTouristTaxCollected/GetTouristTaxCollectedQueryHandler';
import { GetMyReceiptsQueryHandler } from '@Contexts/Payments/Application/Queries/GetMyReceipts/GetMyReceiptsQueryHandler';
import { GetPayoutAccountQueryHandler } from '@Contexts/Payments/Application/Queries/GetPayoutAccount/GetPayoutAccountQueryHandler';
import { GetPayoutScheduleQueryHandler } from '@Contexts/Payments/Application/Queries/GetPayoutSchedule/GetPayoutScheduleQueryHandler';
import { ReconcileQueryHandler } from '@Contexts/Payments/Application/Queries/Reconcile/ReconcileQueryHandler';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { RecordBookingDatesHandler } from '@Contexts/Payments/Application/Events/RecordBookingDatesHandler';
import { PayoutsSweep } from '@Contexts/Payments/Application/Sweeps/PayoutsSweep';
import { RequestRefundsSweep } from '@Contexts/Payments/Application/Sweeps/RequestRefundsSweep';
import { PaymentDeclaredEvent, PaymentSucceededEvent } from '@Contexts/Payments/Domain/Payment/Events/PaymentEvents';
import { AccountsHosts } from '@Contexts/Payments/Infrastructure/AccountsHosts';
import { AccountsAdministrators } from '@Contexts/Payments/Infrastructure/AccountsAdministrators';
import { ListingsAsCities } from '@Contexts/Payments/Infrastructure/ListingsAsCities';
import { ListingsAsActors } from '@Contexts/Payments/Infrastructure/ListingsAsActors';
import {
  HttpPaymentProvider,
  UnconfiguredPaymentProvider,
} from '@Contexts/Payments/Infrastructure/HttpPaymentProvider';
import { PostgresPayments } from '@Contexts/Payments/Infrastructure/PostgresPayments';
import { PostgresPayoutAccounts } from '@Contexts/Payments/Infrastructure/PostgresPayoutAccounts';
import { PostgresPayouts } from '@Contexts/Payments/Infrastructure/PostgresPayouts';
import { PostgresLedger } from '@Contexts/Payments/Infrastructure/PostgresLedger';
import { PostgresProviderEvents } from '@Contexts/Payments/Infrastructure/PostgresProviderEvents';
import { PostgresReceipts } from '@Contexts/Payments/Infrastructure/PostgresReceipts';
import { IReceiptRecords } from '@Contexts/Payments/Domain/Receipt/Ports/IReceiptRecords';

/** The payments of the bookings, read by Booking through its own port (ADR 32). Made here, so that Booking's wiring can give it to its adapter. */
export const paymentStatuses = new PostgresPayments(PostgresDatabase.shared);

/** The payouts the hosts are paid for their bookings, kept in the same database (ADR 37). Made here, so that the sweep and the module share it. */
export const payoutsStore = new PostgresPayouts(PostgresDatabase.shared);

/** The movements of money of the hosts' bookings, written by the provider's confirmed words and read by a host's statement (feature 35). */
export const ledgerStore = new PostgresLedger(PostgresDatabase.shared);

/** The receipts of the movements of money the provider confirmed, numbered from one across OpenStay (feature 46, ADR 50). */
export const receiptStore = new PostgresReceipts(PostgresDatabase.shared);
/** What Accounts' export reads of a traveller's receipts, as Payments' read port (ADR 53). */
export const receiptRecords: IReceiptRecords = receiptStore;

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
  const accounts = new PostgresPayoutAccounts(PostgresDatabase.shared);
  const hosts = new AccountsHosts(accountRoles);
  const providerEvents = new PostgresProviderEvents(PostgresDatabase.shared);
  const provider = paymentProvider({ providerUrl, providerKey });
  // Who acts for a booking's listing is Listings' fact, asked through the port Payments owns (ADR 36).
  const listingActors = new ListingsAsActors(actorsOfListings);
  // The city a booking is in is read when it is confirmed, and kept on its payment for the tourist tax (feature 38).
  const listingCities = new ListingsAsCities(termsOfListings);

  return new Module({
    name: 'Payments',
    commands: [
      {
        event: OpenPayoutAccountCommandEvent,
        handlers: [new OpenPayoutAccountCommandHandler(accounts, hosts, provider)],
      },
      // A host chooses when they are paid: the account keeps the schedule, and the sweep reads it (feature 47).
      {
        event: SetPayoutScheduleCommandEvent,
        handlers: [new SetPayoutScheduleCommandHandler(accounts)],
      },
      {
        event: ApplyProviderEventEventCommandEvent,
        handlers: [new ApplyProviderEventCommandHandler(accounts, providerEvents)],
      },
      {
        event: ApplyPayoutEventCommandEvent,
        handlers: [new ApplyPayoutEventCommandHandler(payoutsStore, providerEvents, ledgerStore)],
      },
      {
        event: ApplyPaymentEventCommandEvent,
        handlers: [new ApplyPaymentEventCommandHandler(paymentStatuses, providerEvents, ledgerStore, receiptStore)],
      },
      {
        event: PayBookingCommandEvent,
        handlers: [new PayBookingCommandHandler(paymentStatuses, provider)],
      },
      {
        event: RefundBookingCommandEvent,
        handlers: [new RefundBookingCommandHandler(paymentStatuses, listingActors)],
      },
      {
        event: DeclarePaidDirectlyCommandEvent,
        handlers: [new DeclarePaidDirectlyCommandHandler(paymentStatuses, listingActors)],
      },
    ],
    // A booking confirmed at once, or accepted by its host, owes its total from its traveller (ADR 32). A booking that lapsed takes no
    // payment, and a payment that comes in for it is refunded (ADR 34). A booking cancelled takes none either, and refunds what its
    // cancellation says is refundable (ADR 35).
    integrationEvents: [
      {
        event: BookingConfirmedIntegrationEvent,
        handlers: [new OpenPaymentDueHandler(paymentStatuses, listingCities)],
      },
      { event: BookingLapsedIntegrationEvent, handlers: [new MarkBookingLapsedHandler(paymentStatuses)] },
      { event: BookingCancelledIntegrationEvent, handlers: [new MarkBookingCancelledHandler(paymentStatuses)] },
      // A booking that moved to other dates before its payment is under way keeps its stay's first night, for its host's payout (ADR 37).
      {
        event: BookingDatesChangedIntegrationEvent,
        handlers: [new RecordBookingDatesHandler(paymentStatuses)],
      },
    ],
    // A payment the provider confirmed tells Booking the booking is paid, in the same transaction's outbox (ADR 32).
    // A host's declaration tells Booking the booking is paid for its lapse, and never that the money is verified (feature 36).
    domainEvents: [
      { event: PaymentSucceededEvent, handlers: [new PublishBookingPaidHandler()] },
      { event: PaymentDeclaredEvent, handlers: [new PublishBookingDeclaredPaidHandler()] },
    ],
    queries: [
      new GetPayoutAccountQueryHandler(accounts),
      new GetPayoutScheduleQueryHandler(accounts),
      new GetBookingRefundsQueryHandler(paymentStatuses, listingActors),
      new GetMyPayoutsQueryHandler(payoutsStore),
      new GetMyStatementQueryHandler(ledgerStore),
      // A host reads what their bookings moved each month of a year, from the same ledger as the statement (feature 48).
      new GetMyEarningsQueryHandler(ledgerStore),
      new GetTouristTaxCollectedQueryHandler(ledgerStore),
      // A traveller lists the receipts of the money they paid or were refunded, the most recent first (feature 46).
      new GetMyReceiptsQueryHandler(receiptStore),
      // Only an administrator reconciles the provider's money with the ledger, and only administrators are asked through Accounts (ADR 41).
      new ReconcileQueryHandler(ledgerStore, provider, new AccountsAdministrators(accountAdministrators)),
    ],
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

/**
 * The sweep that pays each host what its stays earned, once per booking, through the host's enabled account (ADR 37). Made here with the
 * provider the module is given, and run by the composition root on the jobs timer.
 */
export function createPayoutsSweep({
  providerUrl,
  providerKey = '',
}: {
  providerUrl?: string;
  providerKey?: string;
}): PayoutsSweep {
  return new PayoutsSweep(
    paymentStatuses,
    new PostgresPayoutAccounts(PostgresDatabase.shared),
    payoutsStore,
    paymentProvider({ providerUrl, providerKey }),
  );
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
