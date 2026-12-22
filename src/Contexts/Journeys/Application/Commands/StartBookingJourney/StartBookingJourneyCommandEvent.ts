import { CommandEvent } from '@Architecture/Domain';

import { JourneyConstraintsInput } from '@Contexts/Journeys/Domain/Journey/DTOs';

export type StartBookingJourneyPayload = JourneyConstraintsInput;

/** A signed-in account starts a journey to book a place, with what it already knows of it: a place, dates, a party, a budget. */
export class StartBookingJourneyCommandEvent extends CommandEvent<StartBookingJourneyPayload> {}
