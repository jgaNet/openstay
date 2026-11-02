import { compare } from '@Contexts/Payments/Domain/Reconciliation/Reconciliation';

describe('reconciling the provider with the ledger', () => {
  it('matches a pair both sides have with the same amount', () => {
    const result = compare(
      [{ type: 'charge', reference: 'b1', amount: 10000 }],
      [{ type: 'charge', reference: 'b1', amount: 10000 }],
    );
    expect(result).toEqual({ matched: 1, mismatches: [] });
  });

  it('adds the amounts of each pair up on each side before it compares them', () => {
    const result = compare(
      [
        { type: 'refund', reference: 'b1', amount: -2000 },
        { type: 'refund', reference: 'b1', amount: -3000 },
      ],
      [{ type: 'refund', reference: 'b1', amount: -5000 }],
    );
    expect(result).toEqual({ matched: 1, mismatches: [] });
  });

  it('shows a movement the provider has and OpenStay does not, with null on its side', () => {
    const result = compare([{ type: 'payout', reference: 'b2', amount: -8000 }], []);
    expect(result).toEqual({
      matched: 0,
      mismatches: [{ type: 'payout', reference: 'b2', provider: -8000, openstay: null }],
    });
  });

  it('shows a movement OpenStay has and the provider does not, with null on the provider side', () => {
    const result = compare([], [{ type: 'fee', reference: 'b3', amount: -300 }]);
    expect(result).toEqual({
      matched: 0,
      mismatches: [{ type: 'fee', reference: 'b3', provider: null, openstay: -300 }],
    });
  });

  it('shows both amounts of a pair the two sides disagree on', () => {
    const result = compare(
      [{ type: 'charge', reference: 'b4', amount: 12000 }],
      [{ type: 'charge', reference: 'b4', amount: 11000 }],
    );
    expect(result).toEqual({
      matched: 0,
      mismatches: [{ type: 'charge', reference: 'b4', provider: 12000, openstay: 11000 }],
    });
  });

  it('keeps a type and a reference apart: the same booking with another type is another pair', () => {
    const result = compare(
      [{ type: 'charge', reference: 'b5', amount: 9000 }],
      [{ type: 'fee', reference: 'b5', amount: -900 }],
    );
    expect(result.matched).toBe(0);
    expect(result.mismatches).toHaveLength(2);
  });

  it('orders the mismatches by type, then by reference, so that a day always reads alike', () => {
    const result = compare(
      [
        { type: 'refund', reference: 'b9', amount: -1 },
        { type: 'charge', reference: 'b8', amount: 1 },
        { type: 'charge', reference: 'b7', amount: 1 },
      ],
      [],
    );
    expect(result.mismatches.map(({ type, reference }) => `${type}:${reference}`)).toEqual([
      'charge:b7',
      'charge:b8',
      'refund:b9',
    ]);
  });
});
