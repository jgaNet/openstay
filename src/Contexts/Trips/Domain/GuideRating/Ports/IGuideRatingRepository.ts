import { IResult } from '@Architecture/Domain';

import { GuideRating } from '@Contexts/Trips/Domain/GuideRating/GuideRating';

/** Loads and saves the stars travellers gave the shared guides they took (ADR 242), one per person and guide. */
export interface IGuideRatingRepository {
  /** A person's rating of a guide, or null before they rated it. */
  find(guideId: string, accountId: string): Promise<GuideRating | null>;
  /** Saves it at the version it was read at; a second for the same person and guide is a ConcurrencyConflict. */
  save(rating: GuideRating): Promise<IResult<undefined>>;
}
