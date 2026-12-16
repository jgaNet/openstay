import { IPromotionCodeMisses } from '@Contexts/Booking/Domain/Quote/Ports/IPromotionCodeMisses';
import { PromotionCodeGuesser } from '@Contexts/Booking/Domain/Quote/PromotionCodeGuesses';

/**
 * The wrong promotion codes of the day, kept in this process's memory (ADR 156), as sign-in attempts are: a refused quote rolls
 * its transaction back, and a miss must outlive it. Each instance counts its own, which slows guessing down without being a
 * promise across instances; the count of a day is dropped once another day is counted.
 */
export class InMemoryPromotionCodeMisses implements IPromotionCodeMisses {
  #day = '';
  readonly #misses = new Map<string, number>();

  async count(guesser: PromotionCodeGuesser): Promise<number> {
    return guesser.day === this.#day ? (this.#misses.get(keyOf(guesser)) ?? 0) : 0;
  }

  async add(guesser: PromotionCodeGuesser): Promise<void> {
    if (guesser.day !== this.#day) {
      this.#day = guesser.day;
      this.#misses.clear();
    }
    const key = keyOf(guesser);
    this.#misses.set(key, (this.#misses.get(key) ?? 0) + 1);
  }
}

const keyOf = ({ listingId, by }: PromotionCodeGuesser) => `${listingId}\u0000${by ?? ''}`;
