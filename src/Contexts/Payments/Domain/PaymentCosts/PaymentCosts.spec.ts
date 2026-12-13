import { paymentCostsOf } from './PaymentCosts';

describe('The payment costs of a month (feature 83)', () => {
  it('borne by the host for a booking, by Port Ouvert for a donation, and fees the two together', () => {
    const figures = paymentCostsOf(
      '2026-10',
      [
        { kind: 'booking', payments: 3, amount: 57000, fees: 1500 },
        { kind: 'donation', payments: 2, amount: 4000, fees: 180 },
      ],
      { payments: 1, amount: 12000 },
    );

    expect(figures).toEqual({
      month: '2026-10',
      provider: { payments: 5, amount: 61000, fees: 1680, boreByHost: 1500, boreByOpenStay: 180, boreByTraveller: 0 },
      direct: { payments: 1, amount: 12000, fees: 0 },
    });
  });

  it('reads zeros everywhere in a month with nothing', () => {
    expect(paymentCostsOf('2001-01', [], { payments: 0, amount: 0 })).toEqual({
      month: '2001-01',
      provider: { payments: 0, amount: 0, fees: 0, boreByHost: 0, boreByOpenStay: 0, boreByTraveller: 0 },
      direct: { payments: 0, amount: 0, fees: 0 },
    });
  });

  it('reads a kind with no payment as zero of its own fee', () => {
    const figures = paymentCostsOf('2026-10', [{ kind: 'donation', payments: 1, amount: 2000, fees: 60 }], {
      payments: 0,
      amount: 0,
    });
    expect(figures.provider).toEqual({
      payments: 1,
      amount: 2000,
      fees: 60,
      boreByHost: 0,
      boreByOpenStay: 60,
      boreByTraveller: 0,
    });
  });

  it('borne by the traveller for the bookings with a card fee line, the other bookings by their host (feature 90)', () => {
    const figures = paymentCostsOf(
      '2026-10',
      [
        { kind: 'booking', payments: 3, amount: 57000, fees: 1500, feesBorneByTraveller: 400 },
        { kind: 'donation', payments: 2, amount: 4000, fees: 180 },
      ],
      { payments: 0, amount: 0 },
    );

    expect(figures.provider).toEqual({
      payments: 5,
      amount: 61000,
      fees: 1680,
      boreByHost: 1100,
      boreByOpenStay: 180,
      boreByTraveller: 400,
    });
    expect(figures.provider.boreByHost + figures.provider.boreByOpenStay + figures.provider.boreByTraveller).toBe(
      figures.provider.fees,
    );
  });
});
