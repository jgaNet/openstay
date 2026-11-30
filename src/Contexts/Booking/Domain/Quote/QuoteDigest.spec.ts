import { digestOfQuote } from './QuoteDigest';

/** The digest binds an approval to a quote (ADR 100): the same content gives the same digest, and any binding field changed gives another. */
const content = {
  listingId: 'listing-1',
  checkIn: '2027-03-02',
  checkOut: '2027-03-05',
  guests: 2,
  children: 0,
  lines: [
    { label: 'Nights', for: 'host' as const, amount: 30000 },
    { label: 'Cleaning fee', for: 'host' as const, amount: 2000 },
  ],
  currency: 'EUR',
  cancellationPolicy: 'flexible',
  code: null,
};

describe('digestOfQuote', () => {
  it('is the same for the same content, a SHA-256 in hex, whatever the lines are called', () => {
    const digest = digestOfQuote(content);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(digestOfQuote({ ...content, lines: [...content.lines].reverse() })).toBe(digest);
    expect(digestOfQuote({ ...content, lines: [{ label: 'All', for: 'host', amount: 32000 }] })).toBe(digest);
  });

  it('differs when the total, the dates, the guests, the currency, the policy, the code or the listing differ', () => {
    const digest = digestOfQuote(content);
    expect(digestOfQuote({ ...content, lines: [{ label: 'Nights', for: 'host', amount: 30001 }] })).not.toBe(digest);
    expect(digestOfQuote({ ...content, checkOut: '2027-03-06' })).not.toBe(digest);
    expect(digestOfQuote({ ...content, guests: 3 })).not.toBe(digest);
    expect(digestOfQuote({ ...content, children: 1 })).not.toBe(digest);
    expect(digestOfQuote({ ...content, currency: 'GBP' })).not.toBe(digest);
    expect(digestOfQuote({ ...content, cancellationPolicy: 'strict' })).not.toBe(digest);
    expect(digestOfQuote({ ...content, code: 'SUMMER' })).not.toBe(digest);
    expect(digestOfQuote({ ...content, listingId: 'listing-2' })).not.toBe(digest);
  });
});
