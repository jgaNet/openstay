import { PayoutAccount, PayoutAccountStatus } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccount';

const opened = () => {
  const account = PayoutAccount.open({ hostId: 'host-1', providerAccountId: 'acct_1', onboardingUrl: 'https://p/o/1' });
  account.pullDomainEvents();
  return account;
};

describe('PayoutAccount', () => {
  it('is opened pending and records that it was opened', () => {
    const account = PayoutAccount.open({
      hostId: 'host-1',
      providerAccountId: 'acct_1',
      onboardingUrl: 'https://p/o/1',
    });

    expect(account.toSnapshot().status).toBe(PayoutAccountStatus.PENDING);
    expect(account.pullDomainEvents().map(event => event.payload)).toEqual([
      expect.objectContaining({ hostId: 'host-1', providerAccountId: 'acct_1' }),
    ]);
  });

  it('becomes enabled, then disabled, only by the provider saying so, each recorded once', () => {
    const account = opened();

    expect(account.providerSays('enabled', 10).isSuccess()).toBe(true);
    expect(account.providerSays('enabled', 11).isSuccess()).toBe(true);
    expect(account.toSnapshot().status).toBe(PayoutAccountStatus.ENABLED);
    expect(account.pullDomainEvents()).toHaveLength(1);

    account.providerSays('disabled', 12);
    expect(account.toSnapshot().status).toBe(PayoutAccountStatus.DISABLED);
    expect(account.pullDomainEvents()).toHaveLength(1);
  });

  it('ignores a word older than the last one, and a status that is not enabled or disabled', () => {
    const account = opened();
    account.providerSays('disabled', 20);
    account.pullDomainEvents();

    account.providerSays('enabled', 10);
    account.providerSays('pending', 30);
    account.providerSays('nonsense', 30);

    expect(account.toSnapshot().status).toBe(PayoutAccountStatus.DISABLED);
    expect(account.pullDomainEvents()).toEqual([]);
  });
});
