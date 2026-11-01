import { CancelledBy, daysUntil, hostShare, refundableAmount } from '@Contexts/Booking/Domain/Booking/Refund';

/** Check-in on 2030-06-10. The moment of the cancellation is given as a day and a time, in UTC. */
const CHECK_IN = '2030-06-10';
const on = (day: string, time = '12:00:00') => new Date(`${day}T${time}Z`);

/** A quote's lines: nights 200.00, cleaning 25.00 (the host's), tourist tax 10.00 (for the city), platform 0. */
const lines = [
  { label: 'Nights', for: 'host', amount: 20000 },
  { label: 'Cleaning fee', for: 'host', amount: 2500 },
  { label: 'Tourist tax', for: 'external', amount: 1000 },
  { label: 'OpenStay share', for: 'platform', amount: 0 },
];

const refund = (policy: string, day: string, by: CancelledBy = CancelledBy.TRAVELLER, lines_ = lines) =>
  refundableAmount({ lines: lines_, checkIn: CHECK_IN, policy, by, at: on(day) });

describe('Refund of a cancelled booking', () => {
  it('counts whole UTC days from today to check-in', () => {
    expect(daysUntil(CHECK_IN, on('2030-06-09'))).toBe(1);
    expect(daysUntil(CHECK_IN, on('2030-06-10'))).toBe(0);
    expect(daysUntil(CHECK_IN, on('2030-06-09', '23:59:59'))).toBe(1);
    expect(daysUntil(CHECK_IN, on('2030-06-11'))).toBe(-1);
  });

  it('gives the flexible policy back in full one day or more before, and nothing on the day', () => {
    expect(hostShare('flexible', 1)).toBe('all');
    expect(hostShare('flexible', 0)).toBe('nothing');
  });

  it('gives the moderate policy back in full five days or more before, half from one to four, and nothing on the day', () => {
    expect(hostShare('moderate', 5)).toBe('all');
    expect(hostShare('moderate', 4)).toBe('half');
    expect(hostShare('moderate', 1)).toBe('half');
    expect(hostShare('moderate', 0)).toBe('nothing');
  });

  it('gives the strict policy back half seven days or more before, and nothing after', () => {
    expect(hostShare('strict', 7)).toBe('half');
    expect(hostShare('strict', 6)).toBe('nothing');
    expect(hostShare('strict', 0)).toBe('nothing');
  });

  it('refunds the tourist tax in full whoever cancels and whenever, since no stay means no tax', () => {
    expect(refund('strict', '2030-06-10')).toBe(1000);
    expect(refund('flexible', '2030-06-10')).toBe(1000);
  });

  it('refunds everything when the host cancels, whatever the policy and the day', () => {
    expect(refund('strict', '2030-06-10', CancelledBy.HOST)).toBe(23500);
  });

  it('refunds, for a traveller, the tax and the host lines under the policy, and rounds a half down to the cent', () => {
    expect(refund('flexible', '2030-06-09')).toBe(23500);
    expect(refund('moderate', '2030-06-05')).toBe(23500);
    expect(refund('moderate', '2030-06-09')).toBe(1000 + 11250);
    expect(refund('strict', '2030-06-03')).toBe(1000 + 11250);
    const odd = [
      { label: 'Nights', for: 'host', amount: 20001 },
      { label: 'Tourist tax', for: 'external', amount: 0 },
    ];
    expect(refund('strict', '2030-06-03', CancelledBy.TRAVELLER, odd)).toBe(10000);
  });

  it('refuses no policy it was not given: an unknown one is a programming error', () => {
    expect(() => hostShare('lenient', 3)).toThrow('Unknown cancellation policy');
  });
});
