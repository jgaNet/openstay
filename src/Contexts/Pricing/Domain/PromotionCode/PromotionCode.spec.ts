import { PromotionCode } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCode';

const create = (changes: Partial<{ code: string; percent: number; uses: number }> = {}) =>
  PromotionCode.create({ listingId: 'loft-1', code: 'SUMMER20', percent: 20, uses: 2, ...changes });

describe('PromotionCode', () => {
  it('takes a code of 4 to 20 letters and digits, kept in capitals', () => {
    const code = create({ code: 'summer20' });
    expect(code.isSuccess()).toBe(true);
    if (code.isFailure()) return;
    expect(code.data.code).toBe('SUMMER20');
    expect(create({ code: 'ABCD' }).isSuccess()).toBe(true);
    expect(create({ code: 'A'.repeat(20) }).isSuccess()).toBe(true);
  });

  it('refuses a code outside 4 to 20 characters, or with a character that is not a letter or a digit', () => {
    for (const code of ['ABC', 'A'.repeat(21), 'SUM-MER', 'SUMMER 20', '', 'ÉTÉ2026']) {
      const refused = create({ code });
      expect(refused.isFailure() && refused.error.type).toBe('InvalidPromotionCode');
    }
  });

  it('takes a percentage from 1 to 50 and a number of uses of 1 or more, and refuses anything else', () => {
    expect(create({ percent: 1 }).isSuccess()).toBe(true);
    expect(create({ percent: 50 }).isSuccess()).toBe(true);
    for (const [percent, uses] of [
      [0, 2],
      [51, 2],
      [20.5, 2],
      [20, 0],
      [20, 1.5],
    ]) {
      const refused = create({ percent, uses });
      expect(refused.isFailure() && refused.error.type).toBe('InvalidPromotionCode');
    }
  });

  it('records PromotionCodeCreated when it is created, with no use taken', () => {
    const code = create();
    if (code.isFailure()) throw new Error('the fixture is valid');
    expect(code.data.usesLeft).toBe(2);
    const [event] = code.data.pullDomainEvents();
    expect(event.name).toBe('PromotionCodeCreatedEvent');
    expect(event.payload).toMatchObject({ listingId: 'loft-1', code: 'SUMMER20', percent: 20, uses: 2 });
  });

  it('takes one use at a time, records PromotionCodeUsed, and refuses the use once none is left', () => {
    const code = create({ uses: 2 });
    if (code.isFailure()) throw new Error('the fixture is valid');
    code.data.pullDomainEvents();

    expect(code.data.useOnce().isSuccess()).toBe(true);
    expect(code.data.usesLeft).toBe(1);
    expect(code.data.useOnce().isSuccess()).toBe(true);
    expect(code.data.usesLeft).toBe(0);

    const refused = code.data.useOnce();
    expect(refused.isFailure() && refused.error.type).toBe('PromotionCodeNoUseLeft');
    expect(code.data.usesLeft).toBe(0);

    const events = code.data.pullDomainEvents();
    expect(events.map(event => event.name)).toEqual(['PromotionCodeUsedEvent', 'PromotionCodeUsedEvent']);
    expect(events[1].payload).toMatchObject({ code: 'SUMMER20', usesLeft: 0 });
  });

  it('is rebuilt from storage with the uses it had taken, and records nothing', () => {
    const code = PromotionCode.fromSnapshot({
      id: 'b1c7a3e0-0000-4000-8000-000000000001',
      listingId: 'loft-1',
      code: 'SUMMER20',
      percent: 20,
      uses: 3,
      used: 1,
      version: 4,
    });
    expect(code.usesLeft).toBe(2);
    expect(code.pullDomainEvents()).toEqual([]);
    expect(code.toSnapshot()).toMatchObject({ used: 1, version: 4 });
  });
});
