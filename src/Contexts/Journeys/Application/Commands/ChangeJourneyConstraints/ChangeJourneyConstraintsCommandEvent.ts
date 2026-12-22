import { CommandEvent } from '@Architecture/Domain';

import { JourneyConstraintsInput } from '@Contexts/Journeys/Domain/Journey/DTOs';

export interface ChangeJourneyConstraintsPayload {
  journeyId: string;
  /** The parts to replace; a part sent as `null` is cleared, a part left out kept. */
  changes: JourneyConstraintsInput;
}

/** The owner of a journey changes what they want: a place, dates, a party, a budget, any of them. */
export class ChangeJourneyConstraintsCommandEvent extends CommandEvent<ChangeJourneyConstraintsPayload> {}
