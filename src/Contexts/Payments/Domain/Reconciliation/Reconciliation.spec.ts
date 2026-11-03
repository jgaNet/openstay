import { compareMovements, Movement } from '@Contexts/Payments/Domain/Reconciliation/Reconciliation';
import { ReconciliationDay } from '@Contexts/Payments/Domain/Reconciliation/ReconciliationDay';

describe('a reconciliation of a day', () => {
  it('matches the pairs whose type, reference and summed amounts agree', () => {
    const provider: Movement[] = [
      { type: 'charge', reference: 'b1', amount: 18000 },
      { type: 'fee', reference: 'b1', amount: -300 },
    ];
    const openstay: Movement[] = [
      { type: 'charge', reference: 'b1', amount: 18000 },
      { type: 'fee', reference: 'b1', amount: -300 },
    ];
    expect(compareMovements(provider, openstay)).toEqual({ matched: 2, mismatches: [] });
  });

  it('adds up the movements of one pair on each side before comparing them', () => {
    const provider: Movement[] = [
      { type: 'refund', reference: 'b1', amount: -5000 },
      { type: 'refund', reference: 'b1', amount: -2000 },
    ];
    const openstay: Movement[] = [{ type: 'refund', reference: 'b1', amount: -7000 }];
    expect(compareMovements(provider, openstay)).toEqual({ matched: 1, mismatches: [] });
  });

  it('shows a pair with different amounts, one side missing, and orders them by type then reference', () => {
    const provider: Movement[] = [
      { type: 'payout', reference: 'b2', amount: -9000 },
      { type: 'charge', reference: 'b1', amount: 18100 },
      { type: 'refund', reference: 'b3', amount: -500 },
    ];
    const openstay: Movement[] = [
      { type: 'charge', reference: 'b1', amount: 18000 },
      { type: 'fee', reference: 'b1', amount: -300 },
      { type: 'payout', reference: 'b2', amount: -9000 },
    ];
    expect(compareMovements(provider, openstay)).toEqual({
      matched: 1,
      mismatches: [
        { type: 'charge', reference: 'b1', provider: 18100, openstay: 18000 },
        { type: 'fee', reference: 'b1', provider: null, openstay: -300 },
        { type: 'refund', reference: 'b3', provider: -500, openstay: null },
      ],
    });
  });

  it('matches nothing and shows nothing when neither side moved money', () => {
    expect(compareMovements([], [])).toEqual({ matched: 0, mismatches: [] });
  });

  it('accepts only a real day written YYYY-MM-DD', () => {
    expect(ReconciliationDay.create('2026-11-03').isFailure()).toBe(false);
    expect(ReconciliationDay.create('2026-02-30').isFailure()).toBe(true);
    expect(ReconciliationDay.create('03/11/2026').isFailure()).toBe(true);
    expect(ReconciliationDay.create('').isFailure()).toBe(true);
  });
});
