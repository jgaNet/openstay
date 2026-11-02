import { PromotionCode, promotionCodeFieldsOf } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCode';

describe('a promotion code', () => {
  const valid = { listingId: 'listing-1', code: 'friends24', percent: 15, uses: 2 };

  it('is created in capitals, with its uses all left', () => {
    const created = PromotionCode.create(valid);
    expect(created.isFailure()).toBe(false);
    if (created.isFailure()) return;
    expect(created.data.code).toBe('FRIENDS24');
    expect(created.data.usesLeft).toBe(2);
    expect(created.data.toSnapshot().usesTaken).toBe(0);
  });

  it('records its creation, once', () => {
    const created = PromotionCode.create(valid);
    if (created.isFailure()) throw created.error;
    expect(created.data.toSnapshot().listingId).toBe('listing-1');
  });

  it.each([
    ['too short', 'ABC'],
    ['too long', 'A'.repeat(21)],
    ['not letters and digits', 'FRIENDS-24'],
    ['empty', ''],
  ])('refuses a code that is %s', (_, code) => {
    expect(PromotionCode.create({ ...valid, code }).isFailure()).toBe(true);
  });

  it.each([
    ['zero percent', 0],
    ['above fifty', 51],
    ['not whole', 12.5],
    ['not a number', '15'],
  ])('refuses %s', (_, percent) => {
    expect(PromotionCode.create({ ...valid, percent }).isFailure()).toBe(true);
  });

  it.each([
    ['zero uses', 0],
    ['not whole', 1.5],
  ])('refuses %s', (_, uses) => {
    expect(PromotionCode.create({ ...valid, uses }).isFailure()).toBe(true);
  });

  it('accepts the bounds of its percentage and its code', () => {
    expect(promotionCodeFieldsOf({ code: 'ABCD', percent: 1, uses: 1 }).isFailure()).toBe(false);
    expect(promotionCodeFieldsOf({ code: 'A'.repeat(20), percent: 50, uses: 1 }).isFailure()).toBe(false);
  });

  it('takes one use at a time, and the last use cannot be taken twice', () => {
    const created = PromotionCode.create({ ...valid, uses: 1 });
    if (created.isFailure()) throw created.error;
    const promotion = created.data;

    expect(promotion.use().isFailure()).toBe(false);
    expect(promotion.usesLeft).toBe(0);
    expect(promotion.use().isFailure()).toBe(true);
    expect(promotion.offer().isFailure()).toBe(true);
  });

  it('reads back as it was stored, with the uses taken', () => {
    const promotion = PromotionCode.fromSnapshot({
      id: 'code-1',
      listingId: 'listing-1',
      version: 3,
      code: 'FRIENDS24',
      percent: 15,
      uses: 4,
      usesTaken: 1,
    });
    expect(promotion.usesLeft).toBe(3);
    expect(promotion.offer().isFailure()).toBe(false);
    expect(promotion.toSnapshot().version).toBe(3);
  });
});
