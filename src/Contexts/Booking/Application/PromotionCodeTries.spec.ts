import { Result } from '@Architecture/Domain';

import { PromotionCodeNotAvailable } from '@Contexts/Booking/Domain/Quote/QuoteExceptions';
import { WRONG_CODES_A_DAY, WRONG_CODES_A_DAY_UNSIGNED } from '@Contexts/Booking/Domain/Quote/PromotionCodeGuesses';
import { InMemoryPromotionCodeMisses } from '@Contexts/Booking/Infrastructure/InMemoryPromotionCodeMisses';

import { pricedWithCode } from './PromotionCodeTries';

const at = new Date('2027-03-01T10:00:00Z');
const RIGHT = 'FRIENDS2027';

/** Prices a stay with `code` at `listingId` for `by`, as Pricing would: the right code is taken, any other refused. */
function ask(misses: InMemoryPromotionCodeMisses, code: string | null, by: string | null, when = at, listingId = 'l1') {
  let priced = 0;
  const answer = pricedWithCode(misses, { listingId, by, at: when, code }, async () => {
    priced += 1;
    return code === null || code === RIGHT ? Result.ok('lines') : Result.fail(new PromotionCodeNotAvailable());
  });
  return answer.then(result => ({ result, priced }));
}

describe('Wrong promotion codes are bounded by guesser, listing and day (ADR 156)', () => {
  it('lets a traveller give 10 wrong codes at a listing in a day, then tries no code, right or wrong, before the next day', async () => {
    const misses = new InMemoryPromotionCodeMisses();
    for (let i = 0; i < WRONG_CODES_A_DAY; i++) {
      expect((await ask(misses, `WRONG${i}XYZ`, 'traveller-1')).result.error?.type).toBe('PromotionCodeNotAvailable');
    }
    const held = await ask(misses, RIGHT, 'traveller-1');
    expect(held.result.isFailure() && held.result.error.type).toBe('TooManyPromotionCodeTries');
    expect(held.priced).toBe(0);

    // A stay without a code is never held back; another listing, another traveller and the next day are not either.
    expect((await ask(misses, null, 'traveller-1')).result.isSuccess()).toBe(true);
    expect((await ask(misses, RIGHT, 'traveller-1', at, 'l2')).result.isSuccess()).toBe(true);
    expect((await ask(misses, RIGHT, 'traveller-2')).result.isSuccess()).toBe(true);
    expect((await ask(misses, RIGHT, 'traveller-1', new Date('2027-03-02T00:00:01Z'))).result.isSuccess()).toBe(true);
  });

  it('does not count a right code, nor a stay asked without one', async () => {
    const misses = new InMemoryPromotionCodeMisses();
    for (let i = 0; i < WRONG_CODES_A_DAY + 5; i++) {
      expect((await ask(misses, RIGHT, 'traveller-1')).result.isSuccess()).toBe(true);
    }
    expect(await misses.count({ listingId: 'l1', by: 'traveller-1', day: '2027-03-01' })).toBe(0);
  });

  it('counts callers not signed in together, apart from signed-in travellers, whose tries a stranger cannot use up', async () => {
    const misses = new InMemoryPromotionCodeMisses();
    for (let i = 0; i < WRONG_CODES_A_DAY_UNSIGNED; i++) await ask(misses, `GUESS${i}XYZ`, null);
    const held = await ask(misses, RIGHT, null);
    expect(held.result.isFailure() && held.result.error.type).toBe('TooManyPromotionCodeTries');
    expect((await ask(misses, RIGHT, 'traveller-1')).result.isSuccess()).toBe(true);
  });
});
