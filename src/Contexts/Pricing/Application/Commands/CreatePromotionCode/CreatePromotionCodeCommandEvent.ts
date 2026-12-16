import { CommandEvent } from '@Architecture/Domain';

/** Asks for a promotion code on the listing: 8 to 20 letters and digits (a code stored before had 4 to 7, ADR 156), a percentage from 1 to 50 and a number of uses, 1 or more. */
export class CreatePromotionCodeCommandEvent extends CommandEvent<{
  listingId: string;
  code: unknown;
  percent: unknown;
  uses: unknown;
}> {}
