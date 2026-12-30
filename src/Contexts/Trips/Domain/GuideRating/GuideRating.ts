import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { GuideRatingSnapshot } from './DTOs';
import { SharedGuideRatedEvent } from './GuideRatingEvents';
import { InvalidGuideRating } from './GuideRatingExceptions';

const stars = (n: number) => Number.isInteger(n) && n >= 1 && n <= 5;

/**
 * A person's stars for a shared guide they took (ADR 242): one per person and guide, whichever trip they took it in, from 1 to 5, and
 * changed at will. There is no comment, so there is nothing to moderate. Who may rate is the visit's: only one that follows the guide.
 */
export class GuideRating extends AggregateRoot {
  readonly #guideId: string;
  readonly #accountId: string;
  #stars: number;
  #ratedAt: string;

  private constructor(id: Id, version: number, s: Omit<GuideRatingSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.#guideId = s.guideId;
    this.#accountId = s.accountId;
    this.#stars = s.stars;
    this.#ratedAt = s.ratedAt;
  }

  /** A person's first rating of a guide. Refused InvalidGuideRating. */
  static rate(input: { guideId: string; accountId: string; stars: number; at: Date }): IResult<GuideRating> {
    if (!stars(input.stars)) return Result.fail(new InvalidGuideRating());
    const at = input.at.toISOString();
    const rating = new GuideRating(Id.generate(), 0, {
      guideId: input.guideId,
      accountId: input.accountId,
      stars: input.stars,
      ratedAt: at,
    });
    rating.record(
      SharedGuideRatedEvent.set({
        ratingId: rating.id,
        guideId: input.guideId,
        accountId: input.accountId,
        stars: input.stars,
        at,
      }),
    );
    return Result.ok(rating);
  }

  /** Rebuilds a rating from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: GuideRatingSnapshot): GuideRating {
    const { id, version, ...rest } = snapshot;
    if (!rest.guideId || !rest.accountId || !stars(rest.stars)) throw new Error(`Corrupted guide rating ${id}`);
    return new GuideRating(new Id(id), version, rest);
  }

  get id(): string {
    return this._id.value;
  }

  /** Changes the stars; the same stars again record nothing. Refused InvalidGuideRating. */
  changeStars(input: { stars: number; at: Date }): IResult<string> {
    if (!stars(input.stars)) return Result.fail(new InvalidGuideRating());
    if (input.stars === this.#stars) return Result.ok(this.id);
    this.#stars = input.stars;
    this.#ratedAt = input.at.toISOString();
    this.record(
      SharedGuideRatedEvent.set({
        ratingId: this.id,
        guideId: this.#guideId,
        accountId: this.#accountId,
        stars: this.#stars,
        at: this.#ratedAt,
      }),
    );
    return Result.ok(this.id);
  }

  toSnapshot(): GuideRatingSnapshot {
    return {
      id: this.id,
      version: this.version,
      guideId: this.#guideId,
      accountId: this.#accountId,
      stars: this.#stars,
      ratedAt: this.#ratedAt,
    };
  }
}
