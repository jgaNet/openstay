import { CommandEvent } from '@Architecture/Domain';

export interface CreatePromotionCodePayload {
  listingId: string;
  code: string;
  percent: number;
  uses: number;
}

/** A signed-in host creates a promotion code on a listing. Answers the new code's id as the operation's result. */
export class CreatePromotionCodeCommandEvent extends CommandEvent<CreatePromotionCodePayload> {}
