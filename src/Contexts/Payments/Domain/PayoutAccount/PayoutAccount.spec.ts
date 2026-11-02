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
