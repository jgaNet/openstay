import { TermsAnnouncedEvent, TermsPublishedEvent, TermsVersion } from './TermsVersion';
import { MalformedEffectiveAt, TermsNoticeTooShort } from './TermsExceptions';

/**
 * When a version of the terms takes effect (terms, article 4.2): the first one at its publication, or later; any other one announced
 * at least fifteen days before, and the accounts told; an earlier date is refused as TermsNoticeTooShort.
 */
const NOW = new Date('2026-12-16T10:00:00.000Z');
const FIFTEEN_DAYS_LATER = '2026-12-31T10:00:00.000Z';

function publish(effectiveAt: string | undefined, inForce: string | null) {
  return TermsVersion.publish({
    versionName: '2027.1',
    text: 'The terms.',
    by: 'admin-1',
    at: NOW,
    effectiveAt,
    inForce,
  });
}

describe('TermsVersion: when a version takes effect', () => {
  it('takes the first version into effect at its publication when no date is given, and announces it to no one', () => {
    const published = publish(undefined, null);
    expect(published.isSuccess()).toBe(true);
    const terms = published.data!;
    expect(terms.effectiveAt.toISOString()).toBe(NOW.toISOString());
    expect(terms.toSnapshot()).toMatchObject({ publishedAt: NOW.toISOString(), effectiveAt: NOW.toISOString() });
    expect(terms.pullDomainEvents()).toEqual([
      TermsPublishedEvent.set({
        version: '2027.1',
        by: 'admin-1',
        at: NOW.toISOString(),
        effectiveAt: NOW.toISOString(),
      }),
    ]);
  });

  it('takes the first version into effect at any later date given, and refuses one before its publication', () => {
    expect(publish('2027-01-01', null).data!.effectiveAt.toISOString()).toBe('2027-01-01T00:00:00.000Z');
    expect(publish(NOW.toISOString(), null).isSuccess()).toBe(true);

    const earlier = publish('2026-12-15T10:00:00Z', null);
    expect(earlier.isFailure()).toBe(true);
    expect(earlier.error).toBeInstanceOf(TermsNoticeTooShort);
    expect(earlier.error!.type).toBe('TermsNoticeTooShort');
  });

  it('takes a version published while another is in force into effect fifteen days later, and announces it', () => {
    const published = publish(undefined, '2026.1');
    expect(published.isSuccess()).toBe(true);
    const terms = published.data!;
    expect(terms.effectiveAt.toISOString()).toBe(FIFTEEN_DAYS_LATER);
    const events = terms.pullDomainEvents();
    expect(events).toHaveLength(2);
    expect(events[1]).toEqual(
      TermsAnnouncedEvent.set({
        termsId: terms.toSnapshot().id,
        version: '2027.1',
        effectiveAt: FIFTEEN_DAYS_LATER,
        replaces: '2026.1',
      }),
    );
  });

  it('accepts a later date while another is in force, the thirty days of an important change included', () => {
    expect(publish(FIFTEEN_DAYS_LATER, '2026.1').isSuccess()).toBe(true);
    expect(publish('2027-01-15T10:00:00+00:00', '2026.1').data!.effectiveAt.toISOString()).toBe(
      '2027-01-15T10:00:00.000Z',
    );
  });

  it('refuses a date earlier than fifteen days after the publication while another is in force, naming the earliest', () => {
    const refused = publish('2026-12-31T09:59:59Z', '2026.1');
    expect(refused.isFailure()).toBe(true);
    expect(refused.error).toBeInstanceOf(TermsNoticeTooShort);
    expect(refused.error!.context).toMatchObject({ earliest: FIFTEEN_DAYS_LATER });
  });

  it('refuses a date that is not an ISO 8601 date or instant', () => {
    for (const malformed of ['soon', '31/12/2026', '2026-13-45', '2027-01-15T10:00']) {
      const refused = publish(malformed, null);
      expect(refused.isFailure()).toBe(true);
      expect(refused.error).toBeInstanceOf(MalformedEffectiveAt);
    }
  });

  it('rebuilds a stored version with its date, and records nothing', () => {
    const terms = publish(undefined, '2026.1').data!;
    const rebuilt = TermsVersion.fromSnapshot(terms.toSnapshot());
    expect(rebuilt.effectiveAt.toISOString()).toBe(FIFTEEN_DAYS_LATER);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
    expect(() => TermsVersion.fromSnapshot({ ...terms.toSnapshot(), effectiveAt: 'never' })).toThrow();
  });
});
