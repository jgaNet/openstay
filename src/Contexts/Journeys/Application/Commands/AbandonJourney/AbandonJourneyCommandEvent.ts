import { CommandEvent } from '@Architecture/Domain';

export interface AbandonJourneyPayload {
  journeyId: string;
}

/** The owner of a journey gives it up; nothing it led to is cancelled. */
export class AbandonJourneyCommandEvent extends CommandEvent<AbandonJourneyPayload> {}
