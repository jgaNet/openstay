import { digestOfDateChange } from './DateChangeDigest';

const content = {
  bookingId: 'b-1',
  status: 'confirmed',
  checkIn: '2027-05-02',
  checkOut: '2027-05-05',
  total: 32000,
  currency: 'EUR',
  newCheckIn: '2027-05-02',
  newCheckOut: '2027-05-04',
  newTotal: 22000,
};

describe('the digest of a change of dates (ADR 100)', () => {
  it('is a SHA-256 in hex, the same for the same booking, dates and price', () => {
    expect(digestOfDateChange(content)).toMatch(/^[0-9a-f]{64}$/);
    expect(digestOfDateChange({ ...content })).toBe(digestOfDateChange(content));
  });

  it('changes with the booking as it is, with the new dates and with what they would cost', () => {
    const digest = digestOfDateChange(content);
    expect(digestOfDateChange({ ...content, status: 'cancelled' })).not.toBe(digest);
    expect(digestOfDateChange({ ...content, checkOut: '2027-05-06' })).not.toBe(digest);
    expect(digestOfDateChange({ ...content, total: 33000 })).not.toBe(digest);
    expect(digestOfDateChange({ ...content, newCheckOut: '2027-05-03' })).not.toBe(digest);
    expect(digestOfDateChange({ ...content, newTotal: 22001 })).not.toBe(digest);
    expect(digestOfDateChange({ ...content, currency: 'CHF' })).not.toBe(digest);
  });
});
