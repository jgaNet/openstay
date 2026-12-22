import { CommandEvent } from '@Architecture/Domain';

export interface NoteJourneyQuotePayload {
  journeyId: string;
  /** The quote Booking gave the owner, by its id. */
  quoteId: string;
}

/** The owner of a journey notes on it the quote Booking gave them. */
export class NoteJourneyQuoteCommandEvent extends CommandEvent<NoteJourneyQuotePayload> {}
