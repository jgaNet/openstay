import { IResult, Result } from '@Architecture/Domain';

import { IPromotionCodeMisses } from '@Contexts/Booking/Domain/Quote/Ports/IPromotionCodeMisses';
import { guesserOf, mayTryPromotionCode } from '@Contexts/Booking/Domain/Quote/PromotionCodeGuesses';
import { TooManyPromotionCodeTries } from '@Contexts/Booking/Domain/Quote/QuoteExceptions';

/**
 * Prices a stay with a promotion code under the bound on wrong codes (ADR 156): past the day's wrong codes, the code is not tried
 * and the stay is refused by `TooManyPromotionCodeTries`; a refusal for the code (`PromotionCodeNotAvailable`) counts one more.
 * A stay asked without a code is priced as it is.
 */
export async function pricedWithCode<T>(
  misses: IPromotionCodeMisses,
  { listingId, by, at, code }: { listingId: string; by: string | null; at: Date; code: string | null },
  price: () => Promise<IResult<T>>,
): Promise<IResult<T>> {
  if (code === null) return price();
  const guesser = guesserOf(listingId, by, at);
  if (!mayTryPromotionCode(guesser, await misses.count(guesser))) return Result.fail(new TooManyPromotionCodeTries());
  const priced = await price();
  if (priced.isFailure() && priced.error.type === 'PromotionCodeNotAvailable') await misses.add(guesser);
  return priced;
}
