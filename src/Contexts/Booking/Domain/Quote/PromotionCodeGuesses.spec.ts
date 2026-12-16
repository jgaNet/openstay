import { guesserOf, mayTryPromotionCode, WRONG_CODES_A_DAY, WRONG_CODES_A_DAY_UNSIGNED } from './PromotionCodeGuesses';

describe('PromotionCodeGuesses (ADR 156)', () => {
  it('counts by listing, caller and UTC day', () => {
    expect(guesserOf('l1', 'a1', new Date('2027-03-01T23:59:59Z'))).toEqual({
      listingId: 'l1',
      by: 'a1',
      day: '2027-03-01',
    });
  });

  it('lets a signed-in traveller 10 wrong codes a day, and every caller not signed in 30 together', () => {
    const traveller = guesserOf('l1', 'a1', new Date('2027-03-01T10:00:00Z'));
    expect(mayTryPromotionCode(traveller, WRONG_CODES_A_DAY - 1)).toBe(true);
    expect(mayTryPromotionCode(traveller, WRONG_CODES_A_DAY)).toBe(false);
    const unsigned = guesserOf('l1', null, new Date('2027-03-01T10:00:00Z'));
    expect(mayTryPromotionCode(unsigned, WRONG_CODES_A_DAY_UNSIGNED - 1)).toBe(true);
    expect(mayTryPromotionCode(unsigned, WRONG_CODES_A_DAY_UNSIGNED)).toBe(false);
  });
});
