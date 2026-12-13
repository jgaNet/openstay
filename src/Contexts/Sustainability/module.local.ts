import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { Clock } from '@SharedKernel/Application/Clock';
import {
  DonationPaidIntegrationEvent,
  DonationFailedIntegrationEvent,
  MonthlyDonationChargedIntegrationEvent,
  MonthlyDonationLapsedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { DonateCommandEvent } from '@Contexts/Sustainability/Application/Commands/Donate/DonateCommandEvent';
import { DonateCommandHandler } from '@Contexts/Sustainability/Application/Commands/Donate/DonateCommandHandler';
import { IDonationPayments } from '@Contexts/Sustainability/Application/Ports/IDonationPayments';
import { IAdministrators } from '@Contexts/Sustainability/Application/Ports/IAdministrators';
import { IMonthlyBookings } from '@Contexts/Sustainability/Application/Ports/IMonthlyBookings';
import { IProviderFees } from '@Contexts/Sustainability/Application/Ports/IProviderFees';
import { SetRunningCostsCommandEvent } from '@Contexts/Sustainability/Application/Commands/SetRunningCosts/SetRunningCostsCommandEvent';
import { SetRunningCostsCommandHandler } from '@Contexts/Sustainability/Application/Commands/SetRunningCosts/SetRunningCostsCommandHandler';
import { RunningCostsSetHandler } from '@Contexts/Sustainability/Application/Events/RunningCostsSetHandler';
import { GetTransparencyQueryHandler } from '@Contexts/Sustainability/Application/Queries/GetTransparency/GetTransparencyQueryHandler';
import { RunningCostsSetEvent } from '@Contexts/Sustainability/Domain/Transparency/RunningCostsEvents';
import { PostgresRunningCosts } from '@Contexts/Sustainability/Infrastructure/PostgresRunningCosts';
import { PostgresTransparencyQueries } from '@Contexts/Sustainability/Infrastructure/PostgresTransparencyQueries';
import { ITravellerBookings } from '@Contexts/Sustainability/Application/Ports/ITravellerBookings';
import { DonationPledgedHandler } from '@Contexts/Sustainability/Application/Events/DonationPledgedHandler';
import { DonationPaidIntegrationEventHandler } from '@Contexts/Sustainability/Application/Events/DonationPaidIntegrationEventHandler';
import { DonationFailedIntegrationEventHandler } from '@Contexts/Sustainability/Application/Events/DonationFailedIntegrationEventHandler';
import { GetDonationQueryHandler } from '@Contexts/Sustainability/Application/Queries/GetDonation/GetDonationQueryHandler';
import { GetMyDonationsQueryHandler } from '@Contexts/Sustainability/Application/Queries/GetMyDonations/GetMyDonationsQueryHandler';
import { GetDonorsQueryHandler } from '@Contexts/Sustainability/Application/Queries/GetDonors/GetDonorsQueryHandler';
import { DonationPledgedEvent } from '@Contexts/Sustainability/Domain/Donation/Events/DonationEvents';
import { PostgresDonations } from '@Contexts/Sustainability/Infrastructure/PostgresDonations';
import { PostgresDonationQueries } from '@Contexts/Sustainability/Infrastructure/PostgresDonationQueries';
import { PledgeMonthlyDonationCommandEvent } from '@Contexts/Sustainability/Application/Commands/PledgeMonthlyDonation/PledgeMonthlyDonationCommandEvent';
import { PledgeMonthlyDonationCommandHandler } from '@Contexts/Sustainability/Application/Commands/PledgeMonthlyDonation/PledgeMonthlyDonationCommandHandler';
import { StopMonthlyDonationCommandEvent } from '@Contexts/Sustainability/Application/Commands/StopMonthlyDonation/StopMonthlyDonationCommandEvent';
import { StopMonthlyDonationCommandHandler } from '@Contexts/Sustainability/Application/Commands/StopMonthlyDonation/StopMonthlyDonationCommandHandler';
import { ChangeMonthlyDonationAmountCommandEvent } from '@Contexts/Sustainability/Application/Commands/ChangeMonthlyDonationAmount/ChangeMonthlyDonationAmountCommandEvent';
import { ChangeMonthlyDonationAmountCommandHandler } from '@Contexts/Sustainability/Application/Commands/ChangeMonthlyDonationAmount/ChangeMonthlyDonationAmountCommandHandler';
import { GetMonthlyDonationQueryHandler } from '@Contexts/Sustainability/Application/Queries/GetMonthlyDonation/GetMonthlyDonationQueryHandler';
import { GetMyMonthlyDonationsQueryHandler } from '@Contexts/Sustainability/Application/Queries/GetMyMonthlyDonations/GetMyMonthlyDonationsQueryHandler';
import { MonthlyDonationPledgedHandler } from '@Contexts/Sustainability/Application/Events/MonthlyDonationPledgedHandler';
import { MonthlyDonationStoppedHandler } from '@Contexts/Sustainability/Application/Events/MonthlyDonationStoppedHandler';
import { MonthlyDonationAmountChangedHandler } from '@Contexts/Sustainability/Application/Events/MonthlyDonationAmountChangedHandler';
import { MonthlyDonationLapsedHandler } from '@Contexts/Sustainability/Application/Events/MonthlyDonationLapsedHandler';
import { MonthlyDonationChargedIntegrationEventHandler } from '@Contexts/Sustainability/Application/Events/MonthlyDonationChargedIntegrationEventHandler';
import { MonthlyDonationLapsedIntegrationEventHandler } from '@Contexts/Sustainability/Application/Events/MonthlyDonationLapsedIntegrationEventHandler';
import {
  MonthlyDonationAmountChangedEvent,
  MonthlyDonationLapsedEvent,
  MonthlyDonationPledgedEvent,
  MonthlyDonationStoppedEvent,
} from '@Contexts/Sustainability/Domain/MonthlyDonation/MonthlyDonationEvents';
import { PostgresMonthlyDonations } from '@Contexts/Sustainability/Infrastructure/PostgresMonthlyDonations';
import { PostgresMonthlyDonationQueries } from '@Contexts/Sustainability/Infrastructure/PostgresMonthlyDonationQueries';

/**
 * The Sustainability context, wired to the database (feature 80, feature 82). `bookings` answers, from Booking, whether a booking named with a
 * donation is the donor's; `payments` answers, from Payments, whether a provider is configured and the provider's page of a donation; `clock`
 * is Port Ouvert's date. A pledged donation is said to Payments as DonationPledged by its policy; Payments' DonationPaid and DonationFailed come
 * back as integration events and make the donation paid or failed. For the transparency figures (feature 82), `monthlyBookings` answers from
 * Booking how many bookings were confirmed in a window, `providerFees` from Payments what the provider's fees were, and `administrators` from
 * Accounts who may enter a month's running costs, which the policy says to the audit log.
 *
 * A monthly donation (ADR 139) is said to Payments when it is pledged, stopped or changed, each by its policy; Payments'
 * MonthlyDonationCharged comes back as a donation received paid, and MonthlyDonationLapsed lapses it, which its policy says to
 * Notifications as MonthlyDonationInterrupted so that its donor is told.
 */
export function sustainabilityWiring(
  database: PostgresDatabase,
  bookings: ITravellerBookings,
  payments: IDonationPayments,
  monthlyBookings: IMonthlyBookings,
  providerFees: IProviderFees,
  administrators: IAdministrators,
  clock: Clock,
): Module {
  const donations = new PostgresDonations(database);
  const queries = new PostgresDonationQueries(database);
  const monthlyDonations = new PostgresMonthlyDonations(database);
  const monthlyQueries = new PostgresMonthlyDonationQueries(database);

  return new Module({
    name: 'Sustainability',
    commands: [
      { event: DonateCommandEvent, handlers: [new DonateCommandHandler(donations, bookings, payments, clock)] },
      {
        event: PledgeMonthlyDonationCommandEvent,
        handlers: [new PledgeMonthlyDonationCommandHandler(monthlyDonations, payments, clock)],
      },
      {
        event: StopMonthlyDonationCommandEvent,
        handlers: [new StopMonthlyDonationCommandHandler(monthlyDonations, clock)],
      },
      {
        event: ChangeMonthlyDonationAmountCommandEvent,
        handlers: [new ChangeMonthlyDonationAmountCommandHandler(monthlyDonations, clock)],
      },
      {
        event: SetRunningCostsCommandEvent,
        handlers: [new SetRunningCostsCommandHandler(new PostgresRunningCosts(database), administrators, clock)],
      },
    ],
    queries: [
      new GetDonationQueryHandler(queries, payments),
      new GetMyDonationsQueryHandler(queries, payments),
      new GetDonorsQueryHandler(queries),
      new GetMonthlyDonationQueryHandler(monthlyQueries, payments),
      new GetMyMonthlyDonationsQueryHandler(monthlyQueries, payments),
      new GetTransparencyQueryHandler(new PostgresTransparencyQueries(database), monthlyBookings, providerFees),
    ],
    domainEvents: [
      { event: DonationPledgedEvent, handlers: [new DonationPledgedHandler()] },
      { event: RunningCostsSetEvent, handlers: [new RunningCostsSetHandler()] },
      { event: MonthlyDonationPledgedEvent, handlers: [new MonthlyDonationPledgedHandler()] },
      { event: MonthlyDonationStoppedEvent, handlers: [new MonthlyDonationStoppedHandler()] },
      { event: MonthlyDonationAmountChangedEvent, handlers: [new MonthlyDonationAmountChangedHandler()] },
      { event: MonthlyDonationLapsedEvent, handlers: [new MonthlyDonationLapsedHandler()] },
    ],
    integrationEvents: [
      { event: DonationPaidIntegrationEvent, handlers: [new DonationPaidIntegrationEventHandler(donations, clock)] },
      {
        event: DonationFailedIntegrationEvent,
        handlers: [new DonationFailedIntegrationEventHandler(donations, clock)],
      },
      {
        event: MonthlyDonationChargedIntegrationEvent,
        handlers: [new MonthlyDonationChargedIntegrationEventHandler(monthlyDonations, donations, clock)],
      },
      {
        event: MonthlyDonationLapsedIntegrationEvent,
        handlers: [new MonthlyDonationLapsedIntegrationEventHandler(monthlyDonations, clock)],
      },
    ],
  });
}
