import { CommandEvent } from '@Architecture/Domain';

/** A host, or a manager of its organisation, creates a promotion code on a listing: its spelling, its percentage and its uses. */
export class CreatePromotionCodeCommandEvent extends CommandEvent<{
  id: string;
  code: string;
  percent: number;
  uses: number;
}> {}
