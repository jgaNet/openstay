import { IResult } from '@Architecture/Domain';

import { ModerationCase } from '@Contexts/Moderation/Domain/ModerationCase/ModerationCase';

/** The cases in storage: one per listing that was reported. */
export interface IModerationCaseRepository {
  findByListing(listingId: string): Promise<ModerationCase | null>;
  save(moderationCase: ModerationCase): Promise<IResult<undefined>>;
}
