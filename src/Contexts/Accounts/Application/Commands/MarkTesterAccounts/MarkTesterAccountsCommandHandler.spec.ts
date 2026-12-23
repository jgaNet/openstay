import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { Email } from '@SharedKernel/Domain';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { Account } from '@Contexts/Accounts/Domain/Account/Account';
import { AccountRoles } from '@Contexts/Accounts/Domain/Account/AccountRoles';

import { MarkTesterAccountsCommandEvent } from './MarkTesterAccountsCommandEvent';
import { MARKED_BY_CONFIGURATION, MarkTesterAccountsCommandHandler } from './MarkTesterAccountsCommandHandler';

/**
 * The accounts TESTER_EMAILS names are marked at startup: an account, a traveller's or a host's, is marked, by the configuration, at the clock's time; one already a
 * test account is left as it is; an email that is none, names no account, or an account closed is skipped with a log
 * line, and the run succeeds all the same.
 */
const NOW = new Date('2026-12-06T10:00:00.000Z');

function account(email: string, roles: string[]): Account {
  const it = Account.register({
    email: Email.create(email).data!,
    passwordHash: 'hash',
    roles: AccountRoles.create(roles).data!,
  });
  it.pullDomainEvents();
  return it;
}

/** The accounts by the email each was found by: a closed account forgets its email, so here it is kept by the one it had. */
function wired(...known: Account[]) {
  const saved: Account[] = [];
  const byEmail = new Map(known.map(each => [each.email!.value, each]));
  const accounts = {
    findByEmail: async (email: Email) => byEmail.get(email.value) ?? null,
    save: async (it: Account) => (saved.push(it), Result.ok()),
  } as unknown as IAccounts;
  return { handler: new MarkTesterAccountsCommandHandler(accounts, () => NOW), saved };
}

function context() {
  const warnings: string[] = [];
  const published: string[] = [];
  const eventBus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
  const publish = eventBus.publish.bind(eventBus);
  eventBus.publish = ((event, ctx) => (published.push(event.constructor.name), publish(event, ctx))) as typeof publish;
  const logger = {
    info: () => {},
    warn: (message: string) => warnings.push(message),
    error: () => {},
    debug: () => {},
  };
  return { context: new ExecutionContext({ traceId: 'startup', auth: {}, eventBus, logger }), warnings, published };
}

describe('MarkTesterAccountsCommandHandler', () => {
  it('marks a listed host, as nobody, by the configuration, and records the same event an administrator does', async () => {
    const host = account('tester@example.com', ['host']);
    const { handler, saved } = wired(host);
    const { context: ctx, published } = context();

    const result = await handler.execute(MarkTesterAccountsCommandEvent.set({ emails: ['tester@example.com'] }), ctx);

    expect(result.isSuccess() && result.data).toEqual({ marked: [host._id.value], skipped: [] });
    expect(host.isTester).toBe(true);
    expect(saved).toEqual([host]);
    expect(published).toEqual(['AccountMarkedAsTesterEvent']);
    expect(MARKED_BY_CONFIGURATION).toBe('TESTER_EMAILS');
  });

  it('leaves an account already tester as it is, saving nothing', async () => {
    const host = account('tester@example.com', ['host']);
    host.markAsTester({ by: 'admin', at: NOW });
    host.pullDomainEvents();
    const { handler, saved } = wired(host);
    const { context: ctx, warnings } = context();

    const result = await handler.execute(MarkTesterAccountsCommandEvent.set({ emails: ['tester@example.com'] }), ctx);

    expect(result.isSuccess() && result.data).toEqual({ marked: [], skipped: [] });
    expect(saved).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it('marks a traveller as a host is, and skips an unknown email and a closed account with a log line', async () => {
    const traveller = account('traveller@example.com', ['traveller']);
    const closed = account('closed@example.com', ['host']);
    const host = account('tester@example.com', ['host']);
    const { handler, saved } = wired(traveller, closed, host);
    closed.close({ staysToCome: false });
    closed.pullDomainEvents();
    const { context: ctx, warnings } = context();

    const result = await handler.execute(
      MarkTesterAccountsCommandEvent.set({
        emails: [
          'nobody@example.com',
          'not-an-email',
          'traveller@example.com',
          'closed@example.com',
          'tester@example.com',
        ],
      }),
      ctx,
    );

    expect(result.isSuccess() && result.data).toEqual({
      marked: [traveller._id.value, host._id.value],
      skipped: [
        { email: 'nobody@example.com', why: 'NoSuchAccount' },
        { email: 'not-an-email', why: 'InvalidEmail' },
        { email: 'closed@example.com', why: 'AccountIsClosed' },
      ],
    });
    expect(saved).toEqual([traveller, host]);
    expect(warnings).toHaveLength(3);
    // A log writes no whole address: its first letter and its domain.
    expect(warnings.join('\n')).not.toMatch(/[a-z]+@example\.com/);
    expect(traveller.isTester).toBe(true);
    expect(closed.isTester).toBe(false);
  });
});
