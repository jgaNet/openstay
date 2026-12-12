import { CardCheck } from './CardCheck';

const page = (n: number) => ({ id: `cs_setup_${n}`, checkUrl: `https://provider.test/setup/${n}` });
const started = () => CardCheck.startCheck({ accountId: 'acc-1', provider: page(1) }).data as CardCheck;
const at = new Date('2026-12-10T10:00:00.000Z');

describe('A card check (the free-hosting storm)', () => {
  it('starts on the page the provider opened, and records that it started', () => {
    const check = started();

    expect(check.toView()).toEqual({ status: 'started', checkUrl: page(1).checkUrl, verifiedAt: null });
    expect(check.pullDomainEvents().map(e => e.constructor.name)).toEqual(['CardCheckStartedEvent']);
  });

  it('refuses a provider answer with no id or no page: InvalidProviderCardCheck', () => {
    expect(CardCheck.startCheck({ accountId: 'acc-1', provider: { id: '', checkUrl: 'x' } }).error?.type).toBe(
      'InvalidProviderCardCheck',
    );
    expect(started().restartCheck({ id: 'cs', checkUrl: '' }).error?.type).toBe('InvalidProviderCardCheck');
  });

  it('is verified for good once the provider says so, and said again it changes nothing', () => {
    const check = started();
    check.pullDomainEvents();
    check.confirmVerified(at);
    check.confirmVerified(new Date('2027-01-01T00:00:00.000Z'));
    check.endAttempt(page(1).id, 'expired');

    expect(check.toView()).toEqual({ status: 'verified', checkUrl: null, verifiedAt: at.toISOString() });
    expect(check.pullDomainEvents().map(e => e.constructor.name)).toEqual(['CardVerifiedEvent']);
  });

  it('ends only the attempt whose page expired, and a new attempt starts under a key of its own', () => {
    const check = started();
    check.endAttempt('cs_other', 'expired');
    expect(check.status).toBe('started');

    check.endAttempt(page(1).id, 'expired');
    expect(check.status).toBe('ended');
    expect(CardCheck.nextAttempt(check)).toBe(2);

    check.restartCheck(page(2));
    expect(check.toView()).toEqual({ status: 'started', checkUrl: page(2).checkUrl, verifiedAt: null });
    expect(check.attempt).toBe(2);
    expect(CardCheck.idempotencyKeyOf('acc-1', 2)).toBe('card-check:acc-1:2');
  });

  it('restarts nothing while under way or verified', () => {
    const check = started();
    check.restartCheck(page(2));
    expect(check.toView().checkUrl).toBe(page(1).checkUrl);
    expect(check.attempt).toBe(1);
  });

  it('throws on a corrupted snapshot', () => {
    expect(() => CardCheck.fromSnapshot({ ...started().toSnapshot(), attempt: 0 })).toThrow();
  });
});

describe('A verified card check asked for another card (the event-venues storm)', () => {
  it('starts a new attempt on a new page, and a plain restart of a verified check changes nothing', () => {
    const check = started();
    check.confirmVerified(at);
    check.restartCheck(page(2));
    expect(check.toView().status).toBe('verified');

    check.pullDomainEvents();
    check.restartCheck(page(2), true);
    expect(check.toView()).toEqual({ status: 'started', checkUrl: page(2).checkUrl, verifiedAt: at.toISOString() });
    expect(check.pullDomainEvents().map(e => e.constructor.name)).toEqual(['CardCheckStartedEvent']);
  });
});
