import { EventEmitter } from 'events';

import { ExecutionContext, OperationStatus } from '@Architecture/Application';
import { Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { Email } from '@SharedKernel/Domain';

import { UnmarkAccountAsTesterCommandEvent } from '@Contexts/Accounts/Application/Commands/UnmarkAccountAsTester/UnmarkAccountAsTesterCommandEvent';
import { UnmarkAccountAsTesterCommandHandler } from '@Contexts/Accounts/Application/Commands/UnmarkAccountAsTester/UnmarkAccountAsTesterCommandHandler';
import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { Account } from '@Contexts/Accounts/Domain/Account/Account';
import { AccountRoles } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';

import { MarkAccountAsTesterCommandEvent } from './MarkAccountAsTesterCommandEvent';
import { MarkAccountAsTesterCommandHandler } from './MarkAccountAsTesterCommandHandler';

/**
 * An administrator marks an account as a test account (ADR 212), and removes the mark: anyone else is refused at once by the guard, an
 * account that does not exist is not found, a repeat is refused by the aggregate's rule.
 */
const NOW = new Date('2026-12-06T10:00:00.000Z');
const ADMIN = 'admin-1';

function host(): Account {
  const account = Account.register({
    email: Email.create('host@example.com').data!,
    passwordHash: 'hash',
    roles: AccountRoles.create(['host']).data!,
  });
  account.pullDomainEvents();
  return account;
}

function wired(account: Account | null) {
  const saved: Account[] = [];
  const accounts = {
    findById: async () => account,
    save: async (it: Account) => (saved.push(it), Result.ok()),
  } as unknown as IAccounts;
  const queries = { isAdministrator: async (id: string) => id === ADMIN } as unknown as IAccountQueries;
  return {
    mark: new MarkAccountAsTesterCommandHandler(accounts, queries, () => NOW),
    unmark: new UnmarkAccountAsTesterCommandHandler(accounts, queries, () => NOW),
    saved,
  };
}

const as = (subjectId?: string) =>
  new ExecutionContext({
    traceId: 'trace',
    auth: subjectId ? { subjectId, role: 'USER' } : {},
    eventBus: new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() }),
  });
const operation = (event: MarkAccountAsTesterCommandEvent | UnmarkAccountAsTesterCommandEvent, by?: string) =>
  new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() }).publish(event, as(by));
const mark = MarkAccountAsTesterCommandEvent.set({ accountId: 'host-1' });
const unmark = UnmarkAccountAsTesterCommandEvent.set({ accountId: 'host-1' });
const typeOf = (error: unknown) => (error as { type?: string }).type;

describe('MarkAccountAsTesterCommandHandler and UnmarkAccountAsTesterCommandHandler', () => {
  it('marks the account for an administrator, saves it, and removes the mark', async () => {
    const account = host();
    const { mark: marking, unmark: unmarking, saved } = wired(account);

    const marked = await marking.handle(operation(mark, ADMIN));
    expect(marked.status).toBe(OperationStatus.SUCCESS);
    expect(marked.result?.data).toEqual({ id: 'host-1', tester: true });
    expect(saved).toEqual([account]);
    expect(account.isTester).toBe(true);

    const unmarked = await unmarking.handle(operation(unmark, ADMIN));
    expect(unmarked.status).toBe(OperationStatus.SUCCESS);
    expect(unmarked.result?.data).toEqual({ id: 'host-1', tester: false });
    expect(account.isTester).toBe(false);
  });

  it('refuses anyone but an administrator at once, and saves nothing', async () => {
    const account = host();
    const { mark: marking, unmark: unmarking, saved } = wired(account);

    const refused = await marking.handle(operation(mark, 'host-1'));
    expect(refused.status).toBe(OperationStatus.ERROR);
    expect(typeOf(refused.result?.error)).toBe('NotAllowed');
    expect(typeOf((await unmarking.handle(operation(unmark, 'host-1'))).result?.error)).toBe('NotAllowed');
    expect(typeOf((await marking.handle(operation(mark))).result?.error)).toBe('NotAllowed');
    expect(saved).toEqual([]);
    expect(account.isTester).toBe(false);
  });

  it('answers an account that does not exist as not found, and a repeat by the rule that refuses it', async () => {
    expect(typeOf((await wired(null).mark.execute(mark, as(ADMIN))).error)).toBe('NotFound');

    const { mark: marking, unmark: unmarking } = wired(host());
    expect(typeOf((await unmarking.execute(unmark, as(ADMIN))).error)).toBe('AccountNotTester');
    await marking.execute(mark, as(ADMIN));
    expect(typeOf((await marking.execute(mark, as(ADMIN))).error)).toBe('AccountIsTester');
  });
});
