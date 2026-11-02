import { Module } from '@Architecture/Application';

import { applicationDatabase } from '@Bootstrap/Fastify/database';

import { accountAdministrators, accountRoles, organisationMembers } from '@Contexts/Accounts/module.local';
import {
  ApplyProviderEventEventCommandEvent,
  ApplyProviderEventCommandHandler,
  ApplyProviderPaymentEventEventCommandEvent,
  ApplyProviderPaymentEventCommandHandler,
  ApplyProviderPayoutEventCommandHandler,
  ApplyProviderPayoutEventEventCommandEvent,
  DeclarePaidDirectlyCommandEvent,
  DeclarePaidDirectlyCommandHandler,
  OpenPayoutAccountCommandEvent,
  OpenPayoutAccountCommandHandler,
  PayBookingCommandEvent,
  PayBookingCommandHandler,
  RefundBookingCommandEvent,
  RefundBookingCommandHandler,
} from '@Contexts/Payments/Application/Commands';
import {
  BookingCancelledIntegrationEventHandler,
  BookingConfirmedIntegrationEventHandler,
  BookingLapsedIntegrationEventHandler,
  PaymentDeclaredHandler,
  PaymentStatementHandler,
  PaymentSucceededHandler,
  PaymentTouristTaxHandler,
  DisputeStatementHandler,
  PayoutStatementHandler,
  RefundStatementHandler,
  RefundTouristTaxHandler,
} from '@Contexts/Payments/Application/Events';
import {
  GetBookingRefundsQueryHandler,
  GetMyPayoutsQueryHandler,
  GetMyStatementQueryHandler,
  GetPayoutAccountQueryHandler,
  GetTouristTaxCollectedQueryHandler,
  ReconcileQueryHandler,
} from '@Contexts/Payments/Application/Queries';
import { AskOwedRefundsSweep } from '@Contexts/Payments/Application/Sweeps/AskOwedRefundsSweep';
import { AskPayoutsSweep } from '@Contexts/Payments/Application/Sweeps/AskPayoutsSweep';
import {
  BookingCancelledIntegrationEvent,
  BookingConfirmedIntegrationEvent,
  BookingLapsedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';
import {
  PaymentDeclaredEvent,
  DisputeClosedEvent,
  PaymentSucceededEvent,
  RefundSucceededEvent,
} from '@Contexts/Payments/Domain/Payment/Events/PaymentEvents';
import { PayoutPaidEvent } from '@Contexts/Payments/Domain/Payout/Events/PayoutEvents';
import { AccountsAdministrators } from '@Contexts/Payments/Infrastructure/Accounts/AccountsAdministrators';
import { AccountsHosts } from '@Contexts/Payments/Infrastructure/Accounts/AccountsHosts';
import { ListingsActors } from '@Contexts/Payments/Infrastructure/Listings/ListingsActors';
import { listingTermsQueries } from '@Contexts/Listings/module.local';
import { HttpPaymentProvider } from '@Contexts/Payments/Infrastructure/Http/HttpPaymentProvider';
import { SqlitePaymentQueries } from '@Contexts/Payments/Infrastructure/Sqlite/SqlitePaymentQueries';
import { SqlitePaymentRepository } from '@Contexts/Payments/Infrastructure/Sqlite/SqlitePaymentRepository';
import { SqliteProviderEvents } from '@Contexts/Payments/Infrastructure/Sqlite/SqliteProviderEvents';
import { SqlitePayoutAccountQueries } from '@Contexts/Payments/Infrastructure/Sqlite/SqlitePayoutAccountQueries';
import { SqlitePayoutAccountRepository } from '@Contexts/Payments/Infrastructure/Sqlite/SqlitePayoutAccountRepository';
import { SqlitePayoutQueries } from '@Contexts/Payments/Infrastructure/Sqlite/SqlitePayoutQueries';
import { SqliteReconciliationQueries } from '@Contexts/Payments/Infrastructure/Sqlite/SqliteReconciliationQueries';
import { SqlitePayoutRepository } from '@Contexts/Payments/Infrastructure/Sqlite/SqlitePayoutRepository';
import { SqliteStatementLedger } from '@Contexts/Payments/Infrastructure/Sqlite/SqliteStatementLedger';
import { SqliteStatementQueries } from '@Contexts/Payments/Infrastructure/Sqlite/SqliteStatementQueries';
import { SqliteTouristTaxLedger } from '@Contexts/Payments/Infrastructure/Sqlite/SqliteTouristTaxLedger';
import { SqliteTouristTaxQueries } from '@Contexts/Payments/Infrastructure/Sqlite/SqliteTouristTaxQueries';

/** Payout accounts are written once, in the application's database. */
const payoutAccounts = new SqlitePayoutAccountRepository(applicationDatabase);
const payoutAccountQueries = new SqlitePayoutAccountQueries(applicationDatabase);

/** Payments are written once, in the application's database, with the booking's total as it was confirmed. */
const payments = new SqlitePaymentRepository(applicationDatabase);

/** The provider's events applied so far, by id: a delivery of one already heard changes nothing (docs/adr/0031-webhooks-as-they-come.md). */
const providerEvents = new SqliteProviderEvents(applicationDatabase);

/** What Booking reads of a booking's payment, answered from committed rows (docs/adr/0029-paying-a-booking.md). */
export const paymentQueries = new SqlitePaymentQueries(applicationDatabase);

/** Who is a host is Accounts' fact, asked through Payments' own Hosts port. */
const hosts = new AccountsHosts(accountRoles);

/**
 * Who acts for a listing is Listings' fact, asked through Payments' own ListingActors port: the listing's terms as Listings
 * sees them, and the memberships Accounts answers (docs/adr/0034-host-refunds.md).
 */
const listingActors = new ListingsActors(listingTermsQueries, organisationMembers);

/** Payouts are written once per booking, in the application's database; what a host reads of them is answered from committed rows. */
const payouts = new SqlitePayoutRepository(applicationDatabase);
const payoutQueries = new SqlitePayoutQueries(applicationDatabase);

/**
 * The host's statement: a ledger written by each fact the provider confirmed (the charge and the fee, a refund that succeeded, a
 * payout that was paid), and read from committed lines (docs/adr/0037-the-host-statement.md).
 */
const statementLedger = new SqliteStatementLedger(applicationDatabase);
const statementQueries = new SqliteStatementQueries(applicationDatabase);

/**
 * The tourist tax the hosts collect: a ledger written by each payment the provider confirmed (the tax it carried) and each cancellation
 * refund that succeeded (the tax it gave back), and read from committed lines (docs/adr/0040-tourist-tax-collected.md).
 */
const touristTaxLedger = new SqliteTouristTaxLedger(applicationDatabase);
const touristTaxQueries = new SqliteTouristTaxQueries(applicationDatabase);

/** The one payment provider, at PAYMENT_PROVIDER_URL; read when it is asked, so a server without one starts. */
const provider = new HttpPaymentProvider();

/** Who administers OpenStay is Accounts' decision, asked through Payments' own Administrators port (docs/adr/0039-reconciliation-and-its-administrators.md). */
const administrators = new AccountsAdministrators(accountAdministrators);

/** A day's reconciliation reads Payments' ledger, from committed lines, across every host. */
const reconciliationQueries = new SqliteReconciliationQueries(applicationDatabase);

/**
 * The sweep that asks the provider for the refunds owed, again until it takes them. It is not a command: the composition root
 * runs it on the jobs' timer (docs/adr/0032-unpaid-bookings-lapse.md).
 */
export const owedRefundsSweep = new AskOwedRefundsSweep(payments, provider);

/**
 * The sweep that pays the hosts: one payout per paid booking whose check-in has begun, once the host's account is enabled, asked
 * of the provider until it takes it (docs/adr/0035-payouts-once-per-booking.md). Like the refunds' sweep, it runs on the jobs' timer.
 */
export const payoutsSweep = new AskPayoutsSweep(payments, payouts, payoutAccounts, provider);

/**
 * The Payments context, declared by the J4 session (conventions/domain.yaml, ADR 27). It believes the provider, and
 * only the provider: the payout account a host opens and the status the provider's webhook gives it, and a booking's
 * payment, due when the booking is confirmed and paid when the provider says so (docs/adr/0029-paying-a-booking.md).
 */
export const localPaymentsModule = new Module({
  name: 'Payments',
  commands: [
    {
      event: OpenPayoutAccountCommandEvent,
      handlers: [new OpenPayoutAccountCommandHandler(payoutAccounts, hosts, provider)],
    },
    {
      event: ApplyProviderEventEventCommandEvent,
      handlers: [new ApplyProviderEventCommandHandler(payoutAccounts, providerEvents)],
    },
    {
      event: ApplyProviderPaymentEventEventCommandEvent,
      handlers: [new ApplyProviderPaymentEventCommandHandler(payments, providerEvents)],
    },
    {
      event: ApplyProviderPayoutEventEventCommandEvent,
      handlers: [new ApplyProviderPayoutEventCommandHandler(payouts, providerEvents)],
    },
    {
      event: PayBookingCommandEvent,
      handlers: [new PayBookingCommandHandler(payments, provider)],
    },
    {
      event: DeclarePaidDirectlyCommandEvent,
      handlers: [new DeclarePaidDirectlyCommandHandler(payments, listingActors)],
    },
    {
      event: RefundBookingCommandEvent,
      handlers: [new RefundBookingCommandHandler(payments, listingActors)],
    },
  ],
  domainEvents: [
    {
      event: PaymentSucceededEvent,
      handlers: [
        new PaymentSucceededHandler(),
        new PaymentStatementHandler(statementLedger),
        new PaymentTouristTaxHandler(touristTaxLedger),
      ],
    },
    { event: PaymentDeclaredEvent, handlers: [new PaymentDeclaredHandler()] },
    {
      event: RefundSucceededEvent,
      handlers: [new RefundStatementHandler(statementLedger), new RefundTouristTaxHandler(touristTaxLedger)],
    },
    { event: PayoutPaidEvent, handlers: [new PayoutStatementHandler(statementLedger)] },
    { event: DisputeClosedEvent, handlers: [new DisputeStatementHandler(statementLedger)] },
  ],
  integrationEvents: [
    {
      event: BookingConfirmedIntegrationEvent,
      handlers: [new BookingConfirmedIntegrationEventHandler(payments, listingActors)],
    },
    {
      event: BookingCancelledIntegrationEvent,
      handlers: [new BookingCancelledIntegrationEventHandler(payments)],
    },
    {
      event: BookingLapsedIntegrationEvent,
      handlers: [new BookingLapsedIntegrationEventHandler(payments)],
    },
  ],
  queries: [
    new GetPayoutAccountQueryHandler(payoutAccountQueries, hosts),
    new GetBookingRefundsQueryHandler(paymentQueries, listingActors),
    new GetMyPayoutsQueryHandler(payoutQueries),
    new GetMyStatementQueryHandler(statementQueries),
    new GetTouristTaxCollectedQueryHandler(touristTaxQueries),
    new ReconcileQueryHandler(reconciliationQueries, administrators, provider),
  ],
});
