import { IResult, Result } from '@Architecture/Domain';

import { CardFees } from './CardFees';
import { CardFeeNotSettled } from './CardFeeExceptions';

/** The provider the tests play: 1.4 % of the amount, rounded half up, plus 25 (40 in yen). */
const schedule = (amount: number, currency: string) =>
  Math.floor((amount * 14 + 500) / 1000) + (currency === 'JPY' ? 40 : 25);

function fees(asked: [number, string][] = []) {
  return {
    asked,
    feeOn: async (amount: number, currency: string): Promise<IResult<number>> => {
      asked.push([amount, currency]);
      return Result.ok(schedule(amount, currency));
    },
  };
}

const listed = (...codes: string[]) => ({ isPassedOn: async (country: string) => codes.includes(country) });

describe('CardFees', () => {
  it('finds the line the provider keeps: 167 on 10,000 euro cents', async () => {
    const provider = fees();
    const line = await new CardFees(listed('DE'), provider).lineFor({ country: 'DE', currency: 'EUR', total: 10000 });

    expect(line.isSuccess() && line.data).toBe(167);
    expect(provider.asked).toEqual([
      [10000, 'EUR'],
      [10165, 'EUR'],
      [10167, 'EUR'],
    ]);
    expect(schedule(10000 + 167, 'EUR')).toBe(167);
  });

  it('is the smallest amount for which the fee on the whole payment is itself', async () => {
    for (const total of [1, 99, 1000, 7777, 123456, 99999999]) {
      const line = await new CardFees(listed('FR'), fees()).lineFor({ country: 'FR', currency: 'GBP', total });
      if (line.isFailure() || line.data === null) throw new Error('no line');
      expect(schedule(total + line.data, 'GBP')).toBe(line.data);
      for (let smaller = Math.max(0, line.data - 3); smaller < line.data; smaller++) {
        expect(schedule(total + smaller, 'GBP')).not.toBe(smaller);
      }
    }
  });

  it('asks the schedule in the currency of the quote', async () => {
    const line = await new CardFees(listed('JP'), fees()).lineFor({ country: 'JP', currency: 'JPY', total: 50000 });

    expect(line.isSuccess() && line.data).toBe(751);
  });

  it('has no line for a country that is not listed, and does not ask the provider', async () => {
    const provider = fees();
    const line = await new CardFees(listed('DE'), provider).lineFor({ country: 'FR', currency: 'EUR', total: 10000 });

    expect(line.isSuccess() && line.data).toBeNull();
    expect(provider.asked).toEqual([]);
  });

  it("fails with the provider's refusal", async () => {
    const refusal = new CardFeeNotSettled();
    const line = await new CardFees(listed('DE'), { feeOn: async () => Result.fail(refusal) }).lineFor({
      country: 'DE',
      currency: 'EUR',
      total: 10000,
    });

    expect(line.isFailure() && line.error).toBe(refusal);
  });

  it('gives up on a schedule that never settles', async () => {
    let fee = 0;
    const line = await new CardFees(listed('DE'), { feeOn: async () => Result.ok(++fee) }).lineFor({
      country: 'DE',
      currency: 'EUR',
      total: 10000,
    });

    expect(line.isFailure() && line.error.type).toBe('CardFeeNotSettled');
  });
});
