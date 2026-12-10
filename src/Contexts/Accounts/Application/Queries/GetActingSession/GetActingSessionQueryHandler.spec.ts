import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';

import { FindAccountByEmailQueryHandler } from '@Contexts/Accounts/Application/Queries/FindAccountByEmail/FindAccountByEmailQueryHandler';
import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IActingSessionQueries } from '@Contexts/Accounts/Domain/ActingSession/Ports/IActingSessionQueries';
import { ActingSessionView } from '@Contexts/Accounts/Domain/ActingSession/ActingSessionReadModels';

import { GetActingSessionQueryHandler } from './GetActingSessionQueryHandler';

/**
 * The administrator's reads about acting (ADR 125): their open session, read with their own token or with the session's, and an
 * account found by its email; refused to anyone who is not an administrator, not found when there is nothing.
 */
const NOW = new Date('2026-12-07T10:30:00.000Z');
const OPEN: ActingSessionView = {
  id: 'session-1',
  accountId: 'host-1',
  accountEmail: 'host@example.com',
  reason: 'The owner asked us to fix the settings',
  startedAt: '2026-12-07T10:00:00.000Z',
  endsAt: '2026-12-07T11:00:00.000Z',
};
const FOUND = { id: 'host-1', email: 'host@example.com', roles: ['host' as const], twoFactor: false, suspended: false };

const accounts = {
  isAdministrator: async (id: string) => id === 'admin-1',
  findAccountByEmail: async (email: { value: string }) => (email.value === 'host@example.com' ? FOUND : null),
} as unknown as IAccountQueries;
const sessions = {
  findOpenViewOf: async (administratorId: string, at: Date) =>
    administratorId === 'admin-1' && at.getTime() === NOW.getTime() ? OPEN : null,
} as unknown as IActingSessionQueries;

const as = (auth: { subjectId?: string; actingAdministratorId?: string }) =>
  new ExecutionContext({
    traceId: 'trace',
    auth: { role: 'USER', ...auth },
    eventBus: new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() }),
  });
const typeOf = (error: unknown) => (error as { type?: string }).type;

describe('GetActingSessionQueryHandler', () => {
  const handler = new GetActingSessionQueryHandler(sessions, accounts, () => NOW);

  it('answers the administrator’s open session, with their own token or with the session’s', async () => {
    expect((await handler.handle({}, as({ subjectId: 'admin-1' }))).data).toEqual(OPEN);
    expect((await handler.handle({}, as({ subjectId: 'host-1', actingAdministratorId: 'admin-1' }))).data).toEqual(
      OPEN,
    );
  });

  it('refuses NotAllowed to anyone who is not an administrator, and NotFound to one who acts as nobody', async () => {
    expect(typeOf((await handler.handle({}, as({ subjectId: 'host-1' }))).error)).toBe('NotAllowed');
    const idle = new GetActingSessionQueryHandler(sessions, accounts, () => new Date('2026-12-07T12:00:00.000Z'));
    expect(typeOf((await idle.handle({}, as({ subjectId: 'admin-1' }))).error)).toBe('NotFound');
  });
});

describe('FindAccountByEmailQueryHandler', () => {
  const handler = new FindAccountByEmailQueryHandler(accounts);

  it('answers the account with this email to an administrator, whatever its case', async () => {
    expect((await handler.handle({ email: ' Host@Example.com ' }, as({ subjectId: 'admin-1' }))).data).toEqual(FOUND);
  });

  it('refuses NotAllowed to anyone else, the account an administrator acts as included, and NotFound for an email nobody has', async () => {
    expect(typeOf((await handler.handle({ email: 'host@example.com' }, as({ subjectId: 'host-1' }))).error)).toBe(
      'NotAllowed',
    );
    expect(
      typeOf(
        (
          await handler.handle(
            { email: 'host@example.com' },
            as({ subjectId: 'host-1', actingAdministratorId: 'admin-1' }),
          )
        ).error,
      ),
    ).toBe('NotAllowed');
    expect(typeOf((await handler.handle({ email: 'nobody@example.com' }, as({ subjectId: 'admin-1' }))).error)).toBe(
      'NotFound',
    );
    expect(typeOf((await handler.handle({ email: 'not an email' }, as({ subjectId: 'admin-1' }))).error)).toBe(
      'NotFound',
    );
  });
});
