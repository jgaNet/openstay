import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { UnknownVisibility } from './ListingExceptions';

export type SearchVisibilityName = 'listed' | 'unlisted';

/**
 * Whether the listing's host shows it in the search: `listed`, every listing until its host says otherwise, or `unlisted`, left out of
 * every search and of the travellers' favourites while its page, its quotes and its bookings work as before for anyone who has its id
 * (the unlisted-listing storm). It is the host's choice, apart from the state of a unit of a room type, which is never searched on its
 * own (ADR 109). Who may read a listing at all is `canBeSeenBy`, which it does not change.
 */
export class SearchVisibility extends ValueObject<{ visibility: SearchVisibilityName }> {
  static readonly VALUES: readonly SearchVisibilityName[] = ['listed', 'unlisted'];

  static create(raw: unknown): IResult<SearchVisibility> {
    if (!SearchVisibility.VALUES.includes(raw as SearchVisibilityName)) return Result.fail(new UnknownVisibility(raw));
    return Result.ok(new SearchVisibility({ visibility: raw as SearchVisibilityName }));
  }

  /** The visibility a listing has until its host sets one. */
  static listed(): SearchVisibility {
    return new SearchVisibility({ visibility: 'listed' });
  }

  get name(): SearchVisibilityName {
    return this.value.visibility;
  }

  protected equalsValue(a: { visibility: SearchVisibilityName }, b: { visibility: SearchVisibilityName }): boolean {
    return a.visibility === b.visibility;
  }
}
