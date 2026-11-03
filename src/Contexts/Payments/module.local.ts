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
  SetPayoutScheduleCommandEvent,
  SetPayoutScheduleCommandHandler,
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
  GetMyEarningsQueryHandler,
  GetMyPayoutsQueryHandler,
  GetMyReceiptsQueryHandler,
  GetMyStatementQueryHandler,
  GetPayoutAccountQueryHandler,
  GetPayoutScheduleQueryHandler,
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
import { PostgresEarningsQueries } from '@Contexts/Payments/Infrastructure/Postgres/PostgresEarningsQueries';
import { PostgresPaymentQueries } from '@Contexts/Payments/Infrastructure/Postgres/PostgresPaymentQueries';
import { PostgresPaymentRepository } from '@Contexts/Payments/Infrastructure/Postgres/PostgresPaymentRepository';
import { PostgresProviderEvents } from '@Contexts/Payments/Infrastructure/Postgres/PostgresProviderEvents';
import { PostgresPayoutAccountQueries } from '@Contexts/Payments/Infrastructure/Postgres/PostgresPayoutAccountQueries';
import { PostgresPayoutAccountRepository } from '@Contexts/Payments/Infrastructure/Postgres/PostgresPayoutAccountRepository';
import { PostgresPayoutQueries } from '@Contexts/Payments/Infrastructure/Postgres/PostgresPayoutQueries';
import { PostgresReceiptNumbers } from '@Contexts/Payments/Infrastructure/Postgres/PostgresReceiptNumbers';
import { PostgresReceiptQueries } from '@Contexts/Payments/Infrastructure/Postgres/PostgresReceiptQueries';
import { PostgresReceiptRepository } from '@Contexts/Payments/Infrastructure/Postgres/PostgresReceiptRepository';
import { PostgresReconciliationQueries } from '@Contexts/Payments/Infrastructure/Postgres/PostgresReconciliationQueries';
import { PostgresPayoutRepository } from '@Contexts/Payments/Infrastructure/Postgres/PostgresPayoutRepository';
import { PostgresStatementLedger } from '@Contexts/Payments/Infrastructure/Postgres/PostgresStatementLedger';
import { PostgresStatementQueries } from '@Contexts/Payments/Infrastructure/Postgres/PostgresStatementQueries';
import { PostgresTouristTaxLedger } from '@Contexts/Payments/Infrastructure/Postgres/PostgresTouristTaxLedger';
import { PostgresTouristTaxQueries } from '@Contexts/Payments/Infrastructure/Postgres/PostgresTouristTaxQueries';

/** Payout accounts are written once, in the application's database. */
const payoutAccounts = new PostgresPayoutAccountRepository(applicationDatabase);
const payoutAccountQueries = new PostgresPayoutAccountQueries(applicationDatabase);

/** Payments are written once, in the application's database, with the booking's total as it was confirmed. */
const payments = new PostgresPaymentRepository(applicationDatabase);

/** Receipts are written in the transaction that numbers them, from the counter the same database keeps; read from committed rows. */
const receipts = new PostgresReceiptRepository(applicationDatabase);
const receiptNumbers = new PostgresReceiptNumbers(applicationDatabase);
const receiptQueries = new PostgresReceiptQueries(applicationDatabase);

/** The provider's events applied so far, by id: a delivery of one already heard changes nothing (docs/adr/0031-webhooks-as-they-come.md). */
const providerEvents = new PostgresProviderEvents(applicationDatabase);

/** What Booking reads of a booking's payment, answered from committed rows (docs/adr/0029-paying-a-booking.md). */
export const paymentQueries = new PostgresPaymentQueries(applicationDatabase);

/** Who is a host is Accounts' fact, asked through Payments' own Hosts port. */
const hosts = new AccountsHosts(accountRoles);

/**
 * Who acts for a listing is Listings' fact, asked through Payments' own ListingActors port: the listing's terms as Listings
 * sees them, and the memberships Accounts answers (docs/adr/0034-host-refunds.md).
 */
const listingActors = new ListingsActors(listingTermsQueries, organisationMembers);

/** Payouts are written once per booking, in the application's database; what a host reads of them is answered from committed rows. */
const payouts = new PostgresPayoutRepository(applicationDatabase);
const payoutQueries = new PostgresPayoutQueries(applicationDatabase);

/**
 * The host's statement: a ledger written by each fact the provider confirmed (the charge and the fee, a refund that succeeded, a
 * payout that was paid), and read from committed lines (docs/adr/0037-the-host-statement.md).
 */
const statementLedger = new PostgresStatementLedger(applicationDatabase);
const statementQueries = new PostgresStatementQueries(applicationDatabase);

/** The host's earnings per month, read from the same committed statement lines (docs/adr/0049-earnings-by-month.md). */
const earningsQueries = new PostgresEarningsQueries(applicationDatabase);

/**
 * The tourist tax the hosts collect: a ledger written by each payment the provider confirmed (the tax it carried) and each cancellation
 * refund that succeeded (the tax it gave back), and read from committed lines (docs/adr/0040-tourist-tax-collected.md).
 */
const touristTaxLedger = new PostgresTouristTaxLedger(applicationDatabase);
const touristTaxQueries = new PostgresTouristTaxQueries(applicationDatabase);

/** The one payment provider, at PAYMENT_PROVIDER_URL; read when it is asked, so a server without one starts. */
const provider = new HttpPaymentProvider();

/** Who administers OpenStay is Accounts' decision, asked through Payments' own Administrators port (docs/adr/0039-reconciliation-and-its-administrators.md). */
const administrators = new AccountsAdministrators(accountAdministrators);

/** A day's reconciliation reads Payments' ledger, from committed lines, across every host. */
const reconciliationQueries = new PostgresReconciliationQueries(applicationDatabase);

/**
 * The sweep that asks the provider for the refunds owed, again until it takes them. It is not a command: the composition root
 * runs it on the jobs' timer (docs/adr/0032-unpaid-bookings-lapse.md).
 */
export const owedRefundsSweep = new AskOwedRefundsSweep(payments, provider);

/**
 * The sweep that pays the hosts: one payout per paid booking whose check-in has begun (or one a week for a host who chose weekly, docs/adr/0048-weekly-payouts.md), once the host's account is enabled, asked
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
      event: SetPayoutScheduleCommandEvent,
      handlers: [new SetPayoutScheduleCommandHandler(payoutAccounts, hosts)],
    },
    {
      event: ApplyProviderEventEventCommandEvent,
      handlers: [new ApplyProviderEventCommandHandler(payoutAccounts, providerEvents)],
    },
    {
      event: ApplyProviderPaymentEventEventCommandEvent,
      handlers: [new ApplyProviderPaymentEventCommandHandler(payments, providerEvents, receipts, receiptNumbers)],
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
    new GetPayoutScheduleQueryHandler(payoutAccountQueries, hosts),
    new GetBookingRefundsQueryHandler(paymentQueries, listingActors),
    new GetMyPayoutsQueryHandler(payoutQueries),
    new GetMyStatementQueryHandler(statementQueries),
    new GetMyEarningsQueryHandler(earningsQueries),
    new GetMyReceiptsQueryHandler(receiptQueries),
    new GetTouristTaxCollectedQueryHandler(touristTaxQueries),
    new ReconcileQueryHandler(reconciliationQueries, administrators, provider),
  ],
});
