import { ReportYear, StayNightsLine, PaidPaymentLine, hostsReportOf } from './HostsReport';

const stay = (overrides: Partial<StayNightsLine> & { bookingId: string }): StayNightsLine => ({
  listingId: 'listing-1',
  hostId: 'host-1',
  currency: 'EUR',
  checkIn: '2026-06-01',
  nights: 2,
  ...overrides,
});

const paid = (overrides: Partial<PaidPaymentLine> & { bookingId: string }): PaidPaymentLine => ({
  amount: 10_000,
  fee: 300,
  refunded: 0,
  ...overrides,
});

describe('ReportYear', () => {
  it('reads a year written with four digits, from its first day to its last', () => {
    const year = ReportYear.create('2026');

    expect(year.isSuccess()).toBe(true);
    if (year.isFailure()) return;
    expect(year.data.from).toBe('2026-01-01');
    expect(year.data.to).toBe('2026-12-31');
  });

  it.each(['26', '20266', '20x6', '', 2026 as unknown as string, undefined])(
    'refuses %p, which is not four digits',
    raw => {
      expect(ReportYear.create(raw).isFailure()).toBe(true);
    },
  );
});

describe('hostsReportOf', () => {
  it('counts a booking paid through the provider, whatever became of it, with its nights, its paid amount less refunds and its fees', () => {
    const rows = hostsReportOf({
      stays: [
        stay({ bookingId: 'b1', nights: 3 }),
        stay({ bookingId: 'b2', nights: 4 }),
        stay({ bookingId: 'b3', nights: 9 }),
      ],
      payments: [
        paid({ bookingId: 'b1', amount: 30_000, fee: 900 }),
        paid({ bookingId: 'b2', amount: 40_000, fee: 1_200, refunded: 10_000 }),
        // No paid payment: a declared or unpaid booking counts nothing, so b3 has no payment line here.
      ],
      countries: new Map([['listing-1', 'FR']]),
      rates: {},
    });

    expect(rows).toEqual([
      {
        hostId: 'host-1',
        country: 'FR',
        currency: 'EUR',
        bookings: 2,
        nights: 7,
        paid: 30_000 + 30_000,
        fees: 900 + 1_200,
        reportable: false,
      },
    ]);
  });

  it('leaves out a booking refunded in full', () => {
    const rows = hostsReportOf({
      stays: [stay({ bookingId: 'b1' })],
      payments: [paid({ bookingId: 'b1', amount: 10_000, refunded: 10_000 })],
      countries: new Map(),
      rates: {},
    });

    expect(rows).toEqual([]);
  });

  it('gives one row per host, country and currency, in the order of host, country and currency', () => {
    const rows = hostsReportOf({
      stays: [
        stay({ bookingId: 'a', hostId: 'host-2', currency: 'EUR', listingId: 'l-fr' }),
        stay({ bookingId: 'b', hostId: 'host-1', currency: 'GBP', listingId: 'l-gb' }),
        stay({ bookingId: 'c', hostId: 'host-1', currency: 'EUR', listingId: 'l-fr' }),
        stay({ bookingId: 'd', hostId: 'host-1', currency: 'EUR', listingId: 'l-de' }),
      ],
      payments: ['a', 'b', 'c', 'd'].map(bookingId => paid({ bookingId })),
      countries: new Map([
        ['l-fr', 'FR'],
        ['l-gb', 'GB'],
        ['l-de', 'DE'],
      ]),
      rates: { GBP: 850_000 },
    });

    expect(rows.map(row => [row.hostId, row.country, row.currency])).toEqual([
      ['host-1', 'DE', 'EUR'],
      ['host-1', 'FR', 'EUR'],
      ['host-1', 'GB', 'GBP'],
      ['host-2', 'FR', 'EUR'],
    ]);
  });

  it('counts a listing with no country in France', () => {
    const rows = hostsReportOf({
      stays: [stay({ bookingId: 'b1', listingId: 'never-set' })],
      payments: [paid({ bookingId: 'b1' })],
      countries: new Map([['never-set', null]]),
      rates: {},
    });

    expect(rows[0].country).toBe('FR');
  });

  it('is reportable at 30 bookings across all its rows', () => {
    const stays = Array.from({ length: 30 }, (_, i) => stay({ bookingId: `b${i}`, currency: i % 2 ? 'EUR' : 'CHF' }));
    const payments = stays.map(({ bookingId }) => paid({ bookingId, amount: 100 }));

    const rows = hostsReportOf({ stays, payments, countries: new Map(), rates: { CHF: 1_000_000 } });

    expect(rows.reduce((sum, row) => sum + row.bookings, 0)).toBe(30);
    expect(rows.every(row => row.reportable)).toBe(true);
  });

  it('is not reportable at 29 bookings and a few euros', () => {
    const stays = Array.from({ length: 29 }, (_, i) => stay({ bookingId: `b${i}` }));
    const payments = stays.map(({ bookingId }) => paid({ bookingId, amount: 100 }));

    const rows = hostsReportOf({ stays, payments, countries: new Map(), rates: {} });

    expect(rows[0].bookings).toBe(29);
    expect(rows[0].reportable).toBe(false);
  });

  it('is reportable at 2,000 euros, converting yen at the rate an administrator set', () => {
    // ¥320 000 at a rate of 160 is 2,000 euros (request 88).
    const rows = hostsReportOf({
      stays: [stay({ bookingId: 'b1', currency: 'JPY' })],
      payments: [paid({ bookingId: 'b1', amount: 320_000 })],
      countries: new Map(),
      rates: { JPY: 160_000_000 },
    });

    expect(rows[0].reportable).toBe(true);
  });

  it('is not reportable one cent below 2,000 euros', () => {
    // 319 999 yen at 160 is just under 2,000 euros.
    const rows = hostsReportOf({
      stays: [stay({ bookingId: 'b1', currency: 'JPY' })],
      payments: [paid({ bookingId: 'b1', amount: 319_999 })],
      countries: new Map(),
      rates: { JPY: 160_000_000 },
    });

    expect(rows[0].reportable).toBe(false);
  });

  it('counts a currency with no rate towards the bookings, never towards the euros', () => {
    const rows = hostsReportOf({
      stays: [stay({ bookingId: 'b1', currency: 'JPY' })],
      payments: [paid({ bookingId: 'b1', amount: 10_000_000 })],
      countries: new Map(),
      rates: {},
    });

    expect(rows[0].reportable).toBe(false);
    expect(rows[0].bookings).toBe(1);
  });

  it('gives every row of a reportable host the same answer', () => {
    const rows = hostsReportOf({
      stays: [
        stay({ bookingId: 'b1', currency: 'EUR' }),
        stay({ bookingId: 'b2', currency: 'JPY', listingId: 'l-jp' }),
      ],
      payments: [paid({ bookingId: 'b1', amount: 200_000 }), paid({ bookingId: 'b2', amount: 1 })],
      countries: new Map([['l-jp', 'JP']]),
      rates: { JPY: 160_000_000 },
    });

    // The euro row alone carries 2,000 euros, so the host is reportable; the yen row carries the same answer.
    expect(rows.map(row => row.reportable)).toEqual([true, true]);
  });
});
