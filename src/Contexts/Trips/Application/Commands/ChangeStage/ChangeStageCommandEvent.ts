import { CommandEvent } from '@Architecture/Domain';

import { BookedElsewhereInput, PlaceInput } from '@Contexts/Trips/Domain/Trip/DTOs';

export interface ChangeStagePayload {
  tripId: string;
  stageId: string;
  place?: PlaceInput;
  checkIn?: string;
  checkOut?: string;
  /** The stay booked outside Akoste for its nights; null when they no longer are. */
  bookedElsewhere?: BookedElsewhereInput | null;
  /** What is worth knowing there, in plain text; null or empty clears it. */
  guide?: string | null;
}

/** A member changes a stage's place or dates, says its nights were booked elsewhere, or writes what is worth knowing there. */
export class ChangeStageCommandEvent extends CommandEvent<ChangeStagePayload> {}
