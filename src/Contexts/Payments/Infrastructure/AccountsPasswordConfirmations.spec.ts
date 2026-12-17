import { AccountsPasswordConfirmations } from './AccountsPasswordConfirmations';

const view = { id: 'host-1', email: 'host@example.com' };
const accounts = (suspended = false) =>
  ({
    findView: async (id: string) => (id === 'host-1' ? view : null),
    findCredentials: async () => ({ id: 'host-1', passwordHash: 'hash-of-right', suspended, sessionEpoch: 0 }),
  }) as never;
const check = async (password: string, hash: string | null) => hash === 'hash-of-right' && password === 'right';

/** The sign-in attempts as Accounts counts them: past 2 failures, the email is held back. */
function attempts() {
  const failures = new Map<string, number>();
  return {
    failures,
    allowed: async (email: string) => (failures.get(email) ?? 0) < 2,
    failed: async (email: string) => void failures.set(email, (failures.get(email) ?? 0) + 1),
    succeeded: async (email: string) => void failures.delete(email),
  };
}

describe('AccountsPasswordConfirmations (ADR 156)', () => {
  it('confirms the account’s own password, and nothing else', async () => {
    const confirmations = new AccountsPasswordConfirmations(accounts(), check);
    expect(await confirmations.confirms('host-1', 'right')).toBe(true);
    expect(await confirmations.confirms('host-1', 'wrong')).toBe(false);
    expect(await confirmations.confirms('host-1', undefined)).toBe(false);
    expect(await confirmations.confirms('host-1', '')).toBe(false);
    expect(await confirmations.confirms('nobody', 'right')).toBe(false);
  });

  it('confirms nothing for a suspended account', async () => {
    expect(await new AccountsPasswordConfirmations(accounts(true), check).confirms('host-1', 'right')).toBe(false);
  });

  it('counts a wrong password in the sign-in attempts, and confirms nothing once the email is held back', async () => {
    const counted = attempts();
    const confirmations = new AccountsPasswordConfirmations(accounts(), check, counted);
    expect(await confirmations.confirms('host-1', 'wrong')).toBe(false);
    expect(await confirmations.confirms('host-1', 'wrong')).toBe(false);
    expect(counted.failures.get('host@example.com')).toBe(2);
    expect(await confirmations.confirms('host-1', 'right')).toBe(false);
  });
});
