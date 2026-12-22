import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { Clock } from '@SharedKernel/Application/Clock';

import { AbandonJourneyCommandEvent } from '@Contexts/Journeys/Application/Commands/AbandonJourney/AbandonJourneyCommandEvent';
import { AbandonJourneyCommandHandler } from '@Contexts/Journeys/Application/Commands/AbandonJourney/AbandonJourneyCommandHandler';
import { ChangeJourneyConstraintsCommandEvent } from '@Contexts/Journeys/Application/Commands/ChangeJourneyConstraints/ChangeJourneyConstraintsCommandEvent';
import { ChangeJourneyConstraintsCommandHandler } from '@Contexts/Journeys/Application/Commands/ChangeJourneyConstraints/ChangeJourneyConstraintsCommandHandler';
import { ChooseJourneyListingCommandEvent } from '@Contexts/Journeys/Application/Commands/ChooseJourneyListing/ChooseJourneyListingCommandEvent';
import { ChooseJourneyListingCommandHandler } from '@Contexts/Journeys/Application/Commands/ChooseJourneyListing/ChooseJourneyListingCommandHandler';
import { NoteJourneyQuoteCommandEvent } from '@Contexts/Journeys/Application/Commands/NoteJourneyQuote/NoteJourneyQuoteCommandEvent';
import { NoteJourneyQuoteCommandHandler } from '@Contexts/Journeys/Application/Commands/NoteJourneyQuote/NoteJourneyQuoteCommandHandler';
import { StartBookingJourneyCommandEvent } from '@Contexts/Journeys/Application/Commands/StartBookingJourney/StartBookingJourneyCommandEvent';
import { StartBookingJourneyCommandHandler } from '@Contexts/Journeys/Application/Commands/StartBookingJourney/StartBookingJourneyCommandHandler';
import { GetJourneyQueryHandler } from '@Contexts/Journeys/Application/Queries/GetJourney/GetJourneyQueryHandler';
import { GetMyJourneysQueryHandler } from '@Contexts/Journeys/Application/Queries/GetMyJourneys/GetMyJourneysQueryHandler';
import { JourneyReading } from '@Contexts/Journeys/Application/JourneyReading';
import { IJourneyListings } from '@Contexts/Journeys/Application/Ports/IJourneyListings';
import { IJourneyStays } from '@Contexts/Journeys/Application/Ports/IJourneyStays';
import { PostgresJourneyQueries } from '@Contexts/Journeys/Infrastructure/PostgresJourneyQueries';
import { PostgresJourneys } from '@Contexts/Journeys/Infrastructure/PostgresJourneys';

/**
 * The Journeys context (ADR 195): a person's goal on Akoste, kept until it is reached or given up, which guides and books nothing.
 * The storm book-accommodation-journey says what it brings; this module starts, changes, abandons and reads a journey, chooses its
 * listing and notes its quote. It asks Listings (`listings`) and Booking (`stays`) through the ports it owns, answered by adapters
 * over their read models; the ports to Accounts and Payments come with the steps that need them. The application is given this
 * module, and its routes, only when the JOURNEYS switch is on (ADR 196).
 */
export function journeysWiring(
  database: PostgresDatabase,
  clock: Clock,
  { listings, stays }: { listings: IJourneyListings; stays: IJourneyStays },
) {
  const journeys = new PostgresJourneys(database);
  const queries = new PostgresJourneyQueries(database);
  const reading = new JourneyReading(listings, stays, clock);

  const module = new Module({
    name: 'Journeys',
    commands: [
      { event: StartBookingJourneyCommandEvent, handlers: [new StartBookingJourneyCommandHandler(journeys, clock)] },
      {
        event: ChangeJourneyConstraintsCommandEvent,
        handlers: [new ChangeJourneyConstraintsCommandHandler(journeys, clock)],
      },
      {
        event: ChooseJourneyListingCommandEvent,
        handlers: [new ChooseJourneyListingCommandHandler(journeys, listings, clock)],
      },
      { event: NoteJourneyQuoteCommandEvent, handlers: [new NoteJourneyQuoteCommandHandler(journeys, stays, clock)] },
      { event: AbandonJourneyCommandEvent, handlers: [new AbandonJourneyCommandHandler(journeys, clock)] },
    ],
    queries: [new GetJourneyQueryHandler(queries, reading), new GetMyJourneysQueryHandler(queries, reading)],
  });

  return { module };
}
