import { reconcile } from '@Contexts/Payments/Domain/Reconciliation/Reconciliation';

const DAY = '2026-03-02';

describe('reconcile', () => {
  it('matches a movement the provider and Port Ouvert both have, by its type and booking, with the same amount', () => {
    const result = reconcile(
      DAY,
      [{ type: 'charge', reference: 'bk_1', currency: 'EUR', amount: 12000 }],
      [{ type: 'charge', reference: 'bk_1', currency: 'EUR', amount: 12000 }],
    );

    expect(result).toEqual({ date: DAY, matched: 1, mismatches: [] });
  });

  it('adds up the lines of a pair on each side before it compares them', () => {
    const result = reconcile(
      DAY,
      [
        { type: 'charge', reference: 'bk_1', currency: 'EUR', amount: 7000 },
        { type: 'charge', reference: 'bk_1', currency: 'EUR', amount: 5000 },
      ],
      [{ type: 'charge', reference: 'bk_1', currency: 'EUR', amount: 12000 }],
    );

    expect(result).toEqual({ date: DAY, matched: 1, mismatches: [] });
  });

  it('names a movement the provider has and Port Ouvert does not, with null where Port Ouvert has none', () => {
    const result = reconcile(DAY, [{ type: 'payout', reference: 'bk_2', currency: 'EUR', amount: -9000 }], []);

    expect(result).toEqual({
      date: DAY,
      matched: 0,
      mismatches: [{ type: 'payout', reference: 'bk_2', currency: 'EUR', provider: -9000, openstay: null }],
    });
  });

  it('names a movement Port Ouvert has and the provider does not, with null where the provider has none', () => {
    const result = reconcile(DAY, [], [{ type: 'refund', reference: 'bk_3', currency: 'EUR', amount: -4000 }]);

    expect(result).toEqual({
      date: DAY,
      matched: 0,
      mismatches: [{ type: 'refund', reference: 'bk_3', currency: 'EUR', provider: null, openstay: -4000 }],
    });
  });

  it('names a pair whose amounts differ, with both amounts', () => {
    const result = reconcile(
      DAY,
      [{ type: 'fee', reference: 'bk_4', currency: 'EUR', amount: -360 }],
      [{ type: 'fee', reference: 'bk_4', currency: 'EUR', amount: -350 }],
    );

    expect(result).toEqual({
      date: DAY,
      matched: 0,
      mismatches: [{ type: 'fee', reference: 'bk_4', currency: 'EUR', provider: -360, openstay: -350 }],
    });
  });

  it('keeps the same reference apart by type, and orders the mismatches by type, then reference', () => {
    const result = reconcile(
      DAY,
      [
        { type: 'payout', reference: 'bk_9', currency: 'EUR', amount: -100 },
        { type: 'charge', reference: 'bk_9', currency: 'EUR', amount: 100 },
        { type: 'charge', reference: 'bk_1', currency: 'EUR', amount: 200 },
      ],
      [{ type: 'charge', reference: 'bk_9', currency: 'EUR', amount: 100 }],
    );

    expect(result.matched).toBe(1);
    expect(result.mismatches.map(m => `${m.type}:${m.reference}`)).toEqual(['charge:bk_1', 'payout:bk_9']);
  });
});

describe('reconcile in several currencies', () => {
  it('matches a pair within one currency only, and names the currency of a mismatch', () => {
    const result = reconcile(
      DAY,
      [{ type: 'charge', reference: 'bk_9', currency: 'GBP', amount: 12000 }],
      [{ type: 'charge', reference: 'bk_9', currency: 'EUR', amount: 12000 }],
    );

    expect(result.matched).toBe(0);
    expect(result.mismatches).toEqual([
      { type: 'charge', reference: 'bk_9', currency: 'EUR', provider: null, openstay: 12000 },
      { type: 'charge', reference: 'bk_9', currency: 'GBP', provider: 12000, openstay: null },
    ]);
  });
});
