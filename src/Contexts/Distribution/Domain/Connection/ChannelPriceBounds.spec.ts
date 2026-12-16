import { withinChannelPriceBounds } from './ChannelPriceBounds';

describe('ChannelPriceBounds (ADR 156)', () => {
  const reference = { nightlyPrice: 10000, currency: 'EUR' };

  it("holds a channel's price to a tenth to ten times the room type's own, both included", () => {
    expect(withinChannelPriceBounds({ price: 1000, currency: 'EUR' }, reference)).toBe(true);
    expect(withinChannelPriceBounds({ price: 100000, currency: 'EUR' }, reference)).toBe(true);
    expect(withinChannelPriceBounds({ price: 999, currency: 'EUR' }, reference)).toBe(false);
    expect(withinChannelPriceBounds({ price: 100001, currency: 'EUR' }, reference)).toBe(false);
    expect(withinChannelPriceBounds({ price: 1, currency: 'EUR' }, reference)).toBe(false);
  });

  it('holds nothing without a reference, in another currency, or against a price of nothing', () => {
    expect(withinChannelPriceBounds({ price: 1, currency: 'EUR' }, undefined)).toBe(true);
    expect(withinChannelPriceBounds({ price: 1, currency: 'CHF' }, reference)).toBe(true);
    expect(withinChannelPriceBounds({ price: 1, currency: 'EUR' }, { nightlyPrice: 0, currency: 'EUR' })).toBe(true);
  });
});
