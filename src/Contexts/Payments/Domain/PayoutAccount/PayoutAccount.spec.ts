import { PayoutAccount } from './PayoutAccount';

const answer = {
  hostId: 'host-1',
  providerAccountId: 'acct_1',
  status: 'pending',
  onboardingUrl: 'https://provider.test/onboard/acct_1',
};

function opened(): PayoutAccount {
  const result = PayoutAccount.create(answer);
  if (result.isFailure()) throw new Error('the account should open');
  return result.data;
}

describe('PayoutAccount', () => {
  it('opens pending with the provider account and its onboarding link, and records that it opened', () => {
    const account = opened();

    expect(account.status).toBe('pending');
    expect(account.onboardingUrl).toBe(answer.onboardingUrl);
    expect(account.providerAccountId).toBe('acct_1');
    const events = account.pullDomainEvents();
    expect(events.map(event => event.name)).toEqual(['PayoutAccountOpenedEvent']);
    expect(events[0]?.payload).toMatchObject({ hostId: 'host-1', providerAccountId: 'acct_1' });
  });

  it('refuses a provider answer that is not a pending account', () => {
    const result = PayoutAccount.create({ ...answer, status: 'enabled' });

    expect(result.isFailure()).toBe(true);
    expect(result.error?.type).toBe('ProviderAccountNotPending');
  });

  it('refuses an answer with no account id, and one with no onboarding link', () => {
    expect(PayoutAccount.create({ ...answer, providerAccountId: '  ' }).error?.type).toBe('InvalidProviderAccount');
    expect(PayoutAccount.create({ ...answer, onboardingUrl: '' }).error?.type).toBe('InvalidOnboardingUrl');
  });

  it('is enabled and disabled only by the provider, and the same word twice is nothing new', () => {
    const account = opened();
    account.pullDomainEvents();

    account.receiveProviderStatus('pending');
    expect(account.status).toBe('pending');
    expect(account.pullDomainEvents()).toEqual([]);

    account.receiveProviderStatus('enabled');
    account.receiveProviderStatus('enabled');
    expect(account.status).toBe('enabled');
    expect(account.pullDomainEvents().map(event => event.name)).toEqual(['PayoutAccountEnabledEvent']);

    account.receiveProviderStatus('disabled');
    expect(account.status).toBe('disabled');
    expect(account.pullDomainEvents().map(event => event.name)).toEqual(['PayoutAccountDisabledEvent']);
  });

  it('is rebuilt from its snapshot, which records nothing and keeps the version it was read at', () => {
    const snapshot = { ...opened().toSnapshot(), version: 3, status: 'enabled' as const };

    const account = PayoutAccount.fromSnapshot(snapshot);

    expect(account.toSnapshot()).toEqual(snapshot);
    expect(account.pullDomainEvents()).toEqual([]);
  });

  it('throws on a stored status that is not one the provider gives', () => {
    const snapshot = { ...opened().toSnapshot(), status: 'frozen' as never };

    expect(() => PayoutAccount.fromSnapshot(snapshot)).toThrow();
  });
});

describe('PayoutAccount schedule (ADR 49)', () => {
  it('is paid daily, with no weekday, until the host chooses otherwise', () => {
    const account = opened();

    expect(account.schedule).toBe('daily');
    expect(account.weekday).toBeNull();
  });

  it('is weekly on the weekday the host names, and records that it was set', () => {
    const account = opened();
    account.pullDomainEvents();

    expect(account.setSchedule('weekly', 'friday').isSuccess()).toBe(true);

    expect(account.schedule).toBe('weekly');
    expect(account.weekday).toBe('friday');
    const events = account.pullDomainEvents();
    expect(events.map(event => event.name)).toEqual(['PayoutScheduleSetEvent']);
    expect(events[0]?.payload).toMatchObject({ hostId: 'host-1', schedule: 'weekly', weekday: 'friday' });
  });

  it('refuses a weekly schedule with no weekday, or one that is not a weekday, and keeps the schedule it had', () => {
    const account = opened();
    account.pullDomainEvents();

    expect(account.setSchedule('weekly', undefined).error?.type).toBe('InvalidWeekday');
    expect(account.setSchedule('weekly', 'funday').error?.type).toBe('InvalidWeekday');
    expect(account.setSchedule('hourly', null).error?.type).toBe('InvalidPayoutSchedule');
    expect(account.schedule).toBe('daily');
    expect(account.pullDomainEvents()).toEqual([]);
  });

  it('is daily with no weekday, whatever weekday was sent with it, and the same schedule twice is nothing new', () => {
    const account = opened();
    account.setSchedule('weekly', 'monday');
    account.pullDomainEvents();

    expect(account.setSchedule('daily', 'monday').isSuccess()).toBe(true);
    expect(account.weekday).toBeNull();
    expect(account.setSchedule('daily', null).isSuccess()).toBe(true);
    expect(account.pullDomainEvents().map(event => event.name)).toEqual(['PayoutScheduleSetEvent']);
  });

  it('is rebuilt from storage with its schedule and weekday', () => {
    const account = opened();
    account.setSchedule('weekly', 'sunday');

    const restored = PayoutAccount.fromSnapshot({ ...account.toSnapshot(), version: 2 });

    expect(restored.schedule).toBe('weekly');
    expect(restored.weekday).toBe('sunday');
    expect(restored.pullDomainEvents()).toEqual([]);
  });
});
