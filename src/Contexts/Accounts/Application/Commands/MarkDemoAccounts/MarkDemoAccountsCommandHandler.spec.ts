import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { Email } from '@SharedKernel/Domain';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { Account } from '@Contexts/Accounts/Domain/Account/Account';
import { AccountRoles } from '@Contexts/Accounts/Domain/Account/AccountRoles';

import { MarkDemoAccountsCommandEvent } from './MarkDemoAccountsCommandEvent';
import { MARKED_BY_CONFIGURATION, MarkDemoAccountsCommandHandler } from './MarkDemoAccountsCommandHandler';

/**
 * The accounts DEMO_EMAILS names are marked at startup: a host is marked, by the configuration, at the clock's time; one already a
 * demo account is left as it is; an email that is none, names no account, or an account closed or no host's is skipped with a log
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
  return { handler: new MarkDemoAccountsCommandHandler(accounts, () => NOW), saved };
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

describe('MarkDemoAccountsCommandHandler', () => {
  it('marks a listed host, as nobody, by the configuration, and records the same event an administrator does', async () => {
    const host = account('demo@example.com', ['host']);
    const { handler, saved } = wired(host);
    const { context: ctx, published } = context();

    const result = await handler.execute(MarkDemoAccountsCommandEvent.set({ emails: ['demo@example.com'] }), ctx);

    expect(result.isSuccess() && result.data).toEqual({ marked: [host._id.value], skipped: [] });
    expect(host.isDemo).toBe(true);
    expect(saved).toEqual([host]);
    expect(published).toEqual(['AccountMarkedAsDemoEvent']);
    expect(MARKED_BY_CONFIGURATION).toBe('DEMO_EMAILS');
  });

  it('leaves an account already demo as it is, saving nothing', async () => {
    const host = account('demo@example.com', ['host']);
    host.markAsDemo({ by: 'admin', at: NOW });
    host.pullDomainEvents();
    const { handler, saved } = wired(host);
    const { context: ctx, warnings } = context();

    const result = await handler.execute(MarkDemoAccountsCommandEvent.set({ emails: ['demo@example.com'] }), ctx);

    expect(result.isSuccess() && result.data).toEqual({ marked: [], skipped: [] });
    expect(saved).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it('skips an unknown email, an account that is no host and a closed one with a log line, and marks the others', async () => {
    const traveller = account('traveller@example.com', ['traveller']);
    const closed = account('closed@example.com', ['host']);
    const host = account('demo@example.com', ['host']);
    const { handler, saved } = wired(traveller, closed, host);
    closed.close({ staysToCome: false });
    closed.pullDomainEvents();
    const { context: ctx, warnings } = context();

    const result = await handler.execute(
      MarkDemoAccountsCommandEvent.set({
        emails: [
          'nobody@example.com',
          'not-an-email',
          'traveller@example.com',
          'closed@example.com',
          'demo@example.com',
        ],
      }),
      ctx,
    );

    expect(result.isSuccess() && result.data).toEqual({
      marked: [host._id.value],
      skipped: [
        { email: 'nobody@example.com', why: 'NoSuchAccount' },
        { email: 'not-an-email', why: 'InvalidEmail' },
        { email: 'traveller@example.com', why: 'NotAHost' },
        { email: 'closed@example.com', why: 'AccountIsClosed' },
      ],
    });
    expect(saved).toEqual([host]);
    expect(warnings).toHaveLength(4);
    // A log writes no whole address: its first letter and its domain.
    expect(warnings.join('\n')).not.toMatch(/[a-z]+@example\.com/);
    expect(warnings[0]).toContain('n***@example.com');
    expect(traveller.isDemo || closed.isDemo).toBe(false);
  });
});
