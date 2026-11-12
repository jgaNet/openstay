import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { Clock } from '@SharedKernel/Application/Clock';
import {
  DonationPaidIntegrationEvent,
  DonationFailedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { DonateCommandEvent } from '@Contexts/Sustainability/Application/Commands/Donate/DonateCommandEvent';
import { DonateCommandHandler } from '@Contexts/Sustainability/Application/Commands/Donate/DonateCommandHandler';
import { IDonationPayments } from '@Contexts/Sustainability/Application/Ports/IDonationPayments';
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

/**
 * The Sustainability context, wired to the database (feature 80). `bookings` answers, from Booking, whether a booking named with a donation
 * is the donor's; `payments` answers, from Payments, whether a provider is configured and the provider's page of a donation; `clock` is
 * OpenStay's date. A pledged donation is said to Payments as DonationPledged by its policy; Payments' DonationPaid and DonationFailed come
 * back as integration events and make the donation paid or failed.
 */
export function sustainabilityWiring(
  database: PostgresDatabase,
  bookings: ITravellerBookings,
  payments: IDonationPayments,
  clock: Clock,
): Module {
  const donations = new PostgresDonations(database);
  const queries = new PostgresDonationQueries(database);

  return new Module({
    name: 'Sustainability',
    commands: [
      { event: DonateCommandEvent, handlers: [new DonateCommandHandler(donations, bookings, payments, clock)] },
    ],
    queries: [
      new GetDonationQueryHandler(queries, payments),
      new GetMyDonationsQueryHandler(queries, payments),
      new GetDonorsQueryHandler(queries),
    ],
    domainEvents: [{ event: DonationPledgedEvent, handlers: [new DonationPledgedHandler()] }],
    integrationEvents: [
      { event: DonationPaidIntegrationEvent, handlers: [new DonationPaidIntegrationEventHandler(donations, clock)] },
      {
        event: DonationFailedIntegrationEvent,
        handlers: [new DonationFailedIntegrationEventHandler(donations, clock)],
      },
    ],
  });
}
