import { refundableNow } from './CancellationDigest';

const lines = [{ label: 'Nights', for: 'host' as const, amount: 30000 }];
const at = new Date('2027-03-01T10:00:00Z');

describe('What cancelling a booking now would refund', () => {
  it('is nothing for a request still waiting for its host, which its traveller withdraws (the withdraw-a-request storm)', () => {
    for (const by of ['traveller', 'host'] as const) {
      expect(
        refundableNow({ status: 'requested', by, cancellationPolicy: 'flexible', checkIn: '2027-03-20', lines, at }),
      ).toBe(0);
    }
  });

  it('is what the policy refunds for a confirmed booking, as before', () => {
    expect(
      refundableNow({
        status: 'confirmed',
        by: 'traveller',
        cancellationPolicy: 'flexible',
        checkIn: '2027-03-20',
        lines,
        at,
      }),
    ).toBe(30000);
  });
});
