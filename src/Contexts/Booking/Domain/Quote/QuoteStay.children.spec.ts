import { QuoteStay } from './QuoteStay';

const stay = { checkIn: '2026-07-01', checkOut: '2026-07-04', guests: 3 };

describe('QuoteStay children', () => {
  it('is 0 when no children are given, and counts children among the guests', () => {
    const none = QuoteStay.create(stay);
    expect(none.isSuccess()).toBe(true);
    if (none.isSuccess()) expect(none.data.children).toBe(0);

    const some = QuoteStay.create({ ...stay, children: 2 });
    expect(some.isSuccess()).toBe(true);
    if (some.isSuccess()) expect(some.data.children).toBe(2);
  });

  it('refuses more children than guests, and children that are not a whole number of 0 or more', () => {
    const more = QuoteStay.create({ ...stay, children: 4 });
    expect(more.isFailure()).toBe(true);
    if (more.isFailure()) expect(more.error.type).toBe('MoreChildrenThanGuests');

    for (const children of [-1, 1.5, '1']) {
      const refused = QuoteStay.create({ ...stay, children });
      expect(refused.isFailure()).toBe(true);
      if (refused.isFailure()) expect(refused.error.type).toBe('InvalidChildren');
    }
  });
});
