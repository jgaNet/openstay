import { Id, IResult, Result } from '@Architecture/Domain';

import { HoldGroupRepeatsListing, HoldGroupSizeOutOfRange } from './HoldExceptions';

/**
 * The same nights held in several listings at once, as one stay (the group-holds storm): from one listing to ten, the most an allotment
 * names, each listing once. The group has its id, generated here, and one end, `ttlSeconds` after the decision, which every hold of it
 * shares: each hold of it is placed by `Hold.placeInGroup` with the group's id and end, refused as `Hold.place` refuses one, and the
 * first refusal refuses the group.
 * Whether the traveller may hold one more stay is the holding limit's (`HoldingLimit.admitsAnotherStay`): a group counts as one.
 */
export class HoldGroup {
  static readonly MAX_LISTINGS = 10;

  private constructor(
    readonly id: string,
    readonly listingIds: readonly string[],
    readonly expiresAt: Date,
  ) {}

  static create({
    listingIds,
    ttlSeconds,
    at,
  }: {
    listingIds: string[];
    ttlSeconds: number;
    at: Date;
  }): IResult<HoldGroup> {
    if (listingIds.length < 1 || listingIds.length > HoldGroup.MAX_LISTINGS) {
      return Result.fail(new HoldGroupSizeOutOfRange(listingIds.length, HoldGroup.MAX_LISTINGS));
    }
    const seen = new Set<string>();
    for (const listingId of listingIds) {
      if (seen.has(listingId)) return Result.fail(new HoldGroupRepeatsListing(listingId));
      seen.add(listingId);
    }
    return Result.ok(new HoldGroup(Id.generate().value, [...listingIds], new Date(at.getTime() + ttlSeconds * 1000)));
  }
}
