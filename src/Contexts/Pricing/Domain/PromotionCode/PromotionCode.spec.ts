import { PromotionCode } from './PromotionCode';

const listingId = 'listing-1';

describe('PromotionCode', () => {
  it('is created with 8 to 20 letters and digits, kept in capitals, with a percentage from 1 to 50 and 1 or more uses', () => {
    const created = PromotionCode.create({ listingId, code: 'friends2026', percent: 10, uses: 3 });
    expect(created.isSuccess() && created.data.code).toBe('FRIENDS2026');
    expect(PromotionCode.create({ listingId, code: 'ABCDEFGH', percent: 1, uses: 1 }).isSuccess()).toBe(true);
    expect(PromotionCode.create({ listingId, code: 'A'.repeat(20), percent: 50, uses: 1 }).isSuccess()).toBe(true);

    expect(PromotionCode.create({ listingId, code: 'ABC', percent: 10, uses: 1 }).isFailure()).toBe(true);
    // A short name is guessed by trying names: a new code is 8 at least.
    expect(PromotionCode.create({ listingId, code: 'ABCD', percent: 10, uses: 1 }).isFailure()).toBe(true);
    expect(PromotionCode.create({ listingId, code: 'ABCDEFG', percent: 10, uses: 1 }).isFailure()).toBe(true);
    expect(PromotionCode.create({ listingId, code: 'A'.repeat(21), percent: 10, uses: 1 }).isFailure()).toBe(true);
    expect(PromotionCode.create({ listingId, code: 'AB-CD', percent: 10, uses: 1 }).isFailure()).toBe(true);
    expect(PromotionCode.create({ listingId, code: 'ABCDEFGH', percent: 0, uses: 1 }).isFailure()).toBe(true);
    expect(PromotionCode.create({ listingId, code: 'ABCDEFGH', percent: 51, uses: 1 }).isFailure()).toBe(true);
    expect(PromotionCode.create({ listingId, code: 'ABCDEFGH', percent: 10, uses: 0 }).isFailure()).toBe(true);
    expect(PromotionCode.create({ listingId, code: 'ABCDEFGH', percent: 10, uses: 1.5 }).isFailure()).toBe(true);
  });

  it('names the refusal: the name, the percentage or the uses, whichever is out of range', () => {
    const name = PromotionCode.create({ listingId, code: 'AB', percent: 10, uses: 1 });
    expect(name.isFailure() && name.error.type).toBe('InvalidPromotionCode');
    const percent = PromotionCode.create({ listingId, code: 'ABCDEFGH', percent: 60, uses: 1 });
    expect(percent.isFailure() && percent.error.type).toBe('InvalidPromotionCodePercent');
    const uses = PromotionCode.create({ listingId, code: 'ABCDEFGH', percent: 10, uses: 0 });
    expect(uses.isFailure() && uses.error.type).toBe('InvalidPromotionCodeUses');
  });

  it('records its creation, and each use records one fact', () => {
    const created = PromotionCode.create({ listingId, code: 'ABCDEFGH', percent: 10, uses: 2 });
    if (created.isFailure()) throw new Error('expected a code');
    const code = created.data;
    expect(code.pullDomainEvents().map(event => event.name)).toEqual(['PromotionCodeCreatedEvent']);

    expect(code.use().isSuccess()).toBe(true);
    expect(code.usesLeft).toBe(1);
    expect(code.pullDomainEvents().map(event => event.name)).toEqual(['PromotionCodeUsedEvent']);
  });

  it('refuses a use once no use is left, and records nothing for the refusal', () => {
    const stored = PromotionCode.fromSnapshot({
      id: 'code-1',
      listingId,
      code: 'ABCD',
      percent: 10,
      uses: 1,
      used: 1,
      version: 4,
    });
    const used = stored.use();
    expect(used.isFailure() && used.error.type).toBe('PromotionCodeNotAvailable');
    expect(stored.pullDomainEvents()).toEqual([]);
    expect(stored.usesLeft).toBe(0);
  });

  it('gives back a use that a refused booking took, and keeps the version it was read at', () => {
    const stored = PromotionCode.fromSnapshot({
      id: 'code-2',
      listingId,
      code: 'ABCD',
      percent: 10,
      uses: 2,
      used: 2,
      version: 7,
    });
    stored.giveBackUse();
    expect(stored.usesLeft).toBe(1);
    expect(stored.version).toBe(7);
    expect(stored.pullDomainEvents()).toEqual([]);
  });

  it('reads a code stored before new codes were 8 long: the rule holds at creation, never when a code is read', () => {
    const old = PromotionCode.fromSnapshot({
      id: 'c',
      listingId,
      code: 'ABCD',
      percent: 10,
      uses: 2,
      used: 0,
      version: 1,
    });
    expect(old.code).toBe('ABCD');
    expect(old.use().isSuccess()).toBe(true);
    const short = PromotionCode.create({ listingId, code: 'ABCD', percent: 10, uses: 1 });
    expect(short.isFailure() && short.error.type).toBe('InvalidPromotionCode');
  });

  it('is rebuilt from storage without a fact, and a corrupted row is a programming error', () => {
    expect(() =>
      PromotionCode.fromSnapshot({ id: 'c', listingId, code: 'ABCD', percent: 10, uses: 1, used: 2, version: 1 }),
    ).toThrow();
    expect(() =>
      PromotionCode.fromSnapshot({ id: 'c', listingId, code: 'AB', percent: 10, uses: 1, used: 0, version: 1 }),
    ).toThrow();
  });
});
