import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { Email } from '@SharedKernel/Domain';

import { Account } from '@Contexts/Accounts/Domain/Account/Account';
import { AccountRoles } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { AccountWelcomedEvent } from '@Contexts/Accounts/Domain/Account/AccountWelcome';
import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';

import { WelcomeAccountsCommandEvent } from './WelcomeAccountsCommandEvent';
import { WelcomeAccountsCommandHandler } from './WelcomeAccountsCommandHandler';

/** An account as one made before the welcome stamp is read: its email verified, and no stamp. */
function older(email: string): Account {
  const registered = Account.register({
    email: Email.create(email).data!,
    passwordHash: 'hash',
    roles: AccountRoles.create(['traveller']).data!,
  });
  return Account.fromSnapshot({ ...registered.toSnapshot(), emailVerified: true, welcomedOn: null });
}

describe('WelcomeAccountsCommandHandler', () => {
  it('stamps every open account that has none, on the day of the start, and leaves the others as they are', async () => {
    const first = older('first@example.com');
    const second = older('second@example.com');
    const stamped = Account.fromSnapshot({ ...older('third@example.com').toSnapshot(), welcomedOn: '2026-01-15' });
    const closed = older('closed@example.com');
    closed.close({ staysToCome: false });
    const all = [first, second, stamped, closed];
    const saved: Account[] = [];
    const accounts: IAccounts = {
      findByEmail: async () => null,
      findById: async id => all.find(account => account._id.value === id) ?? null,
      findIdsNotWelcomed: async () => [first, second, stamped, closed].map(account => account._id.value),
      save: async account => {
        saved.push(account);
        return Result.ok();
      },
    };
    const published: string[] = [];
    const eventBus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    const publish = eventBus.publish.bind(eventBus);
    eventBus.publish = ((event, ctx) => (
      published.push(event.constructor.name),
      publish(event, ctx)
    )) as typeof publish;
    const context = new ExecutionContext({ traceId: 'startup', auth: {}, eventBus });

    const handler = new WelcomeAccountsCommandHandler(accounts, () => new Date('2026-12-11T09:30:00Z'));
    const outcome = await handler.execute(WelcomeAccountsCommandEvent.set({}), context);

    expect(outcome.isSuccess()).toBe(true);
    expect(outcome.data).toEqual({ welcomed: [first._id.value, second._id.value] });
    expect(saved).toEqual([first, second]);
    expect(first.welcomedOn).toBe('2026-12-11');
    expect(stamped.welcomedOn).toBe('2026-01-15');
    expect(closed.welcomedOn).toBeNull();
    expect(published).toEqual([AccountWelcomedEvent.name, AccountWelcomedEvent.name]);
  });
});
