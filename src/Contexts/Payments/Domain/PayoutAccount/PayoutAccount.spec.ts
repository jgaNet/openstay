import { PayoutAccount } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccount';
import {
  PayoutAccountDisabledEvent,
  PayoutAccountEnabledEvent,
  PayoutAccountOpenedEvent,
} from '@Contexts/Payments/Domain/PayoutAccount/Events/PayoutAccountEvents';
import {
  InvalidProviderAccount,
  UnknownAccountStatus,
} from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';
import { PayoutAccountStatus } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountStatus';

const opened = () => {
  const result = PayoutAccount.open({
    hostId: 'host',
    providerAccountId: 'acct_1',
    onboardingUrl: 'https://provider.test/onboard/acct_1',
    status: 'pending',
    at: 100,
  });
  if (result.isFailure()) throw result.error;
  result.data.pullDomainEvents();
  return result.data;
};

describe('PayoutAccount', () => {
  it('keeps the account the provider opened, pending, and records it', () => {
    const result = PayoutAccount.open({
      hostId: 'host',
      providerAccountId: 'acct_1',
      onboardingUrl: 'https://provider.test/onboard/acct_1',
      status: 'pending',
    });

    expect(result.isSuccess()).toBe(true);
    expect(result.data!.status).toBe(PayoutAccountStatus.PENDING);
    expect(result.data!.onboardingUrl).toBe('https://provider.test/onboard/acct_1');
    expect(result.data!.pullDomainEvents()[0]).toBeInstanceOf(PayoutAccountOpenedEvent);
  });

  it.each([
    { providerAccountId: '', onboardingUrl: 'https://x', status: 'pending' },
    { providerAccountId: 'a', onboardingUrl: '', status: 'pending' },
    { providerAccountId: 'a', onboardingUrl: 'https://x', status: 'open' },
  ])('refuses what is not an account: %j', fields => {
    const result = PayoutAccount.open({ hostId: 'host', ...fields });

    expect(result.isFailure()).toBe(true);
    expect(result.error).toBeInstanceOf(InvalidProviderAccount);
  });

  it('is enabled when the provider says so, and records it once', () => {
    const account = opened();

    account.applyProviderStatus({ status: 'enabled', at: 200 });
    account.applyProviderStatus({ status: 'enabled', at: 201 });

    expect(account.status).toBe(PayoutAccountStatus.ENABLED);
    const events = account.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(PayoutAccountEnabledEvent);
  });

  it('is disabled when the provider says so', () => {
    const account = opened();

    account.applyProviderStatus({ status: 'disabled', at: 200 });

    expect(account.status).toBe(PayoutAccountStatus.DISABLED);
    expect(account.pullDomainEvents()[0]).toBeInstanceOf(PayoutAccountDisabledEvent);
  });

  it('ignores a word older than the last one heard', () => {
    const account = opened();
    account.applyProviderStatus({ status: 'enabled', at: 300 });
    account.pullDomainEvents();

    account.applyProviderStatus({ status: 'disabled', at: 200 });

    expect(account.status).toBe(PayoutAccountStatus.ENABLED);
    expect(account.pullDomainEvents()).toEqual([]);
  });

  it('refuses a status the provider does not have', () => {
    const result = opened().applyProviderStatus({ status: 'closed', at: 200 });

    expect(result.isFailure()).toBe(true);
    expect(result.error).toBeInstanceOf(UnknownAccountStatus);
  });

  it('rebuilds from storage and records nothing, and throws on corrupted data', () => {
    const snapshot = { ...opened().toSnapshot(), version: 2 };

    const account = PayoutAccount.fromSnapshot(snapshot);

    expect(account.version).toBe(2);
    expect(account.pullDomainEvents()).toEqual([]);
    expect(() => PayoutAccount.fromSnapshot({ ...snapshot, status: 'x' as PayoutAccountStatus })).toThrow();
  });
});
