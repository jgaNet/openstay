import { EventEmitter } from 'events';

import { jest } from '@jest/globals';

import { ExecutionContext, IOperation, OperationStatus } from '@Architecture/Application';
import { Event, Id, IResult, Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { Email } from '@SharedKernel/Domain';

import { EndActingAsCommandEvent } from '@Contexts/Accounts/Application/Commands/EndActingAs/EndActingAsCommandEvent';
import { EndActingAsCommandHandler } from '@Contexts/Accounts/Application/Commands/EndActingAs/EndActingAsCommandHandler';
import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IActingSessions } from '@Contexts/Accounts/Application/Ports/IActingSessions';
import { Account } from '@Contexts/Accounts/Domain/Account/Account';
import { AccountRoles } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { ActingSession } from '@Contexts/Accounts/Domain/ActingSession/ActingSession';
import { ActingEndedEvent, ActingStartedEvent } from '@Contexts/Accounts/Domain/ActingSession/ActingSessionEvents';
import { digestOfActing } from '@Contexts/Accounts/Domain/ActingSession/ActingDigest';
import { ApprovalMismatch } from '@Contexts/Accounts/Domain/Approval/ApprovalExceptions';
import { IApprovalUses } from '@Contexts/Accounts/Domain/Approval/Ports/IApprovalUses';

import { StartActingAsCommandEvent } from './StartActingAsCommandEvent';
import { StartActingAsCommandHandler, StartedActing } from './StartActingAsCommandHandler';

/**
 * An administrator starts acting as an account and ends it (ADR 125): only an administrator reaches either, with their own token or
 * with the session's; the account must exist; the session decides the rest from the facts the handler reads — the administrator's
 * own two-factor authentication, whether the account is an administrator's, whether the administrator acts already.
 */
const NOW = new Date('2026-12-07T10:00:00.000Z');
const REASON = 'The owner asked us to fix the settings of their listings';
const ADMIN = 'admin-1';
const OTHER_ADMIN = 'admin-2';

function account(email: string, { twoFactor = false, closed = false } = {}): Account {
  const registered = Account.register({
    email: Email.create(email).data!,
    passwordHash: 'hash',
    roles: AccountRoles.create(['host']).data!,
  });
  const snapshot = registered.toSnapshot();
  return Account.fromSnapshot({
    ...snapshot,
    sessionEpoch: 3,
    twoFactor: twoFactor ? { secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', lastStep: null, recoveryCodes: [] } : null,
    ...(closed ? { email: null, passwordHash: null } : {}),
  });
}

function wired({
  admin = account('admin@example.com', { twoFactor: true }),
  target = account('host@example.com') as Account | null,
  open = null as ActingSession | null,
  administrators = [ADMIN, OTHER_ADMIN],
  approvals = undefined as IApprovalUses | undefined,
} = {}) {
  const saved: ActingSession[] = [];
  const byId = new Map<string, Account>([[ADMIN, admin]]);
  if (target) byId.set('host-1', target);
  const accounts = { findById: async (id: string) => byId.get(id) ?? null } as unknown as IAccounts;
  const queries = {
    isAdministrator: async (id: string) => administrators.includes(id),
  } as unknown as IAccountQueries;
  const sessions = {
    findById: async (id: string) => (open && open._id.value === id ? open : null),
    findOpenOf: async (administratorId: string, at: Date) =>
      open && open.administratorId.value === administratorId && open.isOpenAt(at) ? open : null,
    save: async (session: ActingSession) => (saved.push(session), Result.ok()),
  } as unknown as IActingSessions;
  return {
    start: new StartActingAsCommandHandler(sessions, accounts, queries, () => NOW, approvals),
    end: new EndActingAsCommandHandler(sessions, queries, () => new Date('2026-12-07T10:30:00.000Z')),
    saved,
  };
}

const bus = () => new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
function as(auth: { subjectId?: string; actingAdministratorId?: string }) {
  const eventBus = bus();
  const published = jest.spyOn(eventBus, 'publish');
  const context = new ExecutionContext({ traceId: 'trace', auth: { role: 'USER', ...auth }, eventBus });
  const events = () => published.mock.calls.map(([event]) => event as Event<unknown>);
  return { context, events };
}
/** The operation a handler is handed, as the bus makes it for the command. */
const operation = <E extends StartActingAsCommandEvent | EndActingAsCommandEvent>(
  event: E,
  context: ExecutionContext,
) => bus().publish(event as Event<unknown>, context) as unknown as IOperation<E>;
const startAs = (accountId = 'host-1', reason = REASON) => StartActingAsCommandEvent.set({ accountId, reason });
const typeOf = (error: unknown) => (error as { type?: string }).type;

describe('StartActingAsCommandHandler', () => {
  it('opens an hour’s session for an administrator with two-factor, answers what the token is issued from, and records ActingStarted', async () => {
    const { start, saved } = wired();
    const { context, events } = as({ subjectId: ADMIN });

    const done = await start.handle(operation(startAs(), context));

    expect(done.status).toBe(OperationStatus.SUCCESS);
    const answer = done.result?.data as StartedActing;
    expect(answer).toEqual({
      id: saved[0]._id.value,
      accountId: 'host-1',
      administratorId: ADMIN,
      endsAt: '2026-12-07T11:00:00.000Z',
      sessionEpoch: 3,
    });
    expect(events()).toEqual([
      ActingStartedEvent.set({
        sessionId: answer.id,
        administratorId: ADMIN,
        accountId: 'host-1',
        reason: REASON,
        startedAt: '2026-12-07T10:00:00.000Z',
        endsAt: '2026-12-07T11:00:00.000Z',
      }),
    ]);
  });

  it('refuses NotAllowed to anyone who is not an administrator, and to nobody, and saves nothing', async () => {
    const { start, saved } = wired();

    const host = await start.handle(operation(startAs(), as({ subjectId: 'host-1' }).context));
    expect(typeOf(host.result?.error)).toBe('NotAllowed');
    const nobody = await start.handle(operation(startAs(), as({}).context));
    expect(typeOf(nobody.result?.error)).toBe('NotAllowed');
    expect(saved).toEqual([]);
  });

  it('refuses NotFound for an account that does not exist or is closed', async () => {
    const unknown = await wired({ target: null }).start.handle(operation(startAs(), as({ subjectId: ADMIN }).context));
    expect(typeOf(unknown.result?.error)).toBe('NotFound');

    const closed = wired({ target: account('gone@example.com', { closed: true }) });
    const gone = await closed.start.handle(operation(startAs(), as({ subjectId: ADMIN }).context));
    expect(typeOf(gone.result?.error)).toBe('NotFound');
  });

  it('refuses ActingNeedsTwoFactor to an administrator whose own account has no two-factor authentication', async () => {
    const { start, saved } = wired({ admin: account('admin@example.com', { twoFactor: false }) });

    const done = await start.handle(operation(startAs(), as({ subjectId: ADMIN }).context));

    expect(typeOf(done.result?.error)).toBe('ActingNeedsTwoFactor');
    expect(saved).toEqual([]);
  });

  it('refuses InvalidActingReason for a reason out of 10 to 500 characters', async () => {
    const { start } = wired();

    const done = await start.handle(operation(startAs('host-1', ' short '), as({ subjectId: ADMIN }).context));

    expect(typeOf(done.result?.error)).toBe('InvalidActingReason');
  });

  it('refuses CannotActAsAnAdministrator for another administrator’s account', async () => {
    const { start } = wired({ administrators: [ADMIN, 'host-1'] });

    const done = await start.handle(operation(startAs(), as({ subjectId: ADMIN }).context));

    expect(typeOf(done.result?.error)).toBe('CannotActAsAnAdministrator');
  });

  it('refuses AlreadyActing while the administrator’s session is open, with their own token or with the session’s', async () => {
    const open = ActingSession.startActing({
      administratorId: new Id(ADMIN),
      accountId: new Id('someone'),
      reason: REASON,
      at: new Date('2026-12-07T09:30:00.000Z'),
      guards: { administratorHasTwoFactor: true, accountIsAdministrator: false, alreadyActing: false },
    }).data!;
    const { start } = wired({ open });

    const own = await start.handle(operation(startAs(), as({ subjectId: ADMIN }).context));
    expect(typeOf(own.result?.error)).toBe('AlreadyActing');
    const acting = await start.handle(
      operation(startAs(), as({ subjectId: 'someone', actingAdministratorId: ADMIN }).context),
    );
    expect(typeOf(acting.result?.error)).toBe('AlreadyActing');
  });
});

describe('EndActingAsCommandHandler', () => {
  const opened = () =>
    ActingSession.startActing({
      administratorId: new Id(ADMIN),
      accountId: new Id('host-1'),
      reason: REASON,
      at: NOW,
      guards: { administratorHasTwoFactor: true, accountIsAdministrator: false, alreadyActing: false },
    }).data!;

  it('ends the session for the administrator who started it, with the session’s token, and records ActingEnded', async () => {
    const open = opened();
    open.pullDomainEvents();
    const { end, saved } = wired({ open });
    const { context, events } = as({ subjectId: 'host-1', actingAdministratorId: ADMIN });

    const done = await end.handle(operation(EndActingAsCommandEvent.set({ sessionId: open._id.value }), context));

    expect(done.status).toBe(OperationStatus.SUCCESS);
    expect(done.result?.data).toEqual({ id: open._id.value, endedAt: '2026-12-07T10:30:00.000Z' });
    expect(saved).toEqual([open]);
    expect(events()).toEqual([
      ActingEndedEvent.set({
        sessionId: open._id.value,
        administratorId: ADMIN,
        accountId: 'host-1',
        reason: REASON,
        endedAt: '2026-12-07T10:30:00.000Z',
      }),
    ]);
  });

  it('refuses ActingSessionEnded for a session ended already, NotYourActingSession to another administrator, NotAllowed to the account', async () => {
    const open = opened();
    const { end } = wired({ open });
    const ending = EndActingAsCommandEvent.set({ sessionId: open._id.value });

    const host = await end.handle(operation(ending, as({ subjectId: 'host-1' }).context));
    expect(typeOf(host.result?.error)).toBe('NotAllowed');
    const other = await end.handle(operation(ending, as({ subjectId: OTHER_ADMIN }).context));
    expect(typeOf(other.result?.error)).toBe('NotYourActingSession');

    expect((await end.handle(operation(ending, as({ subjectId: ADMIN }).context))).status).toBe(
      OperationStatus.SUCCESS,
    );
    const again = await end.handle(operation(ending, as({ subjectId: ADMIN }).context));
    expect(typeOf(again.result?.error)).toBe('ActingSessionEnded');
  });

  it('refuses NotFound for a session that does not exist', async () => {
    const { end } = wired();

    const done = await end.handle(
      operation(EndActingAsCommandEvent.set({ sessionId: 'nope' }), as({ subjectId: ADMIN }).context),
    );

    expect(typeOf(done.result?.error)).toBe('NotFound');
  });
});

/** Asked by an assistant, a start runs on the administrator's approval (ADR 158): used before, settled after, refused by name. */
describe('StartActingAsCommandHandler on an approval', () => {
  function approvals(use: () => Promise<IResult<undefined>> = async () => Result.ok<undefined>(undefined)) {
    const calls: { use: unknown[][]; settle: unknown[][] } = { use: [], settle: [] };
    const port = {
      use: async (...args: unknown[]) => (calls.use.push(args), use()),
      giveBack: async () => Result.ok<undefined>(undefined),
      settle: async (...args: unknown[]) => (calls.settle.push(args), Result.ok<undefined>(undefined)),
    } as unknown as IApprovalUses;
    return { port, calls };
  }
  const approved = (approvalId = 'approval-1') =>
    StartActingAsCommandEvent.set({ accountId: 'host-1', reason: REASON, approvalId });

  it('uses the approval for this account as found and this reason, starts the session, and settles it executed', async () => {
    const { port, calls } = approvals();
    const { start, saved } = wired({ approvals: port });

    const done = await start.handle(operation(approved(), as({ subjectId: ADMIN }).context));

    expect(done.status).toBe(OperationStatus.SUCCESS);
    expect(calls.use).toEqual([
      [
        'approval-1',
        ADMIN,
        null,
        'StartActingAs',
        { id: 'host-1', arguments: { reason: REASON } },
        digestOfActing({ accountId: 'host-1', email: 'host@example.com' }),
        NOW,
      ],
    ]);
    expect(saved).toHaveLength(1);
    expect(calls.settle).toEqual([
      ['approval-1', ADMIN, { status: 'executed', result: expect.objectContaining({ id: saved[0]._id.value }) }, NOW],
    ]);
  });

  it('starts nothing on an approval that does not match, and refuses it by name', async () => {
    const { port, calls } = approvals(async () => Result.fail(new ApprovalMismatch()));
    const { start, saved } = wired({ approvals: port });

    const done = await start.handle(operation(approved(), as({ subjectId: ADMIN }).context));

    expect(typeOf(done.result?.error)).toBe('ApprovalMismatch');
    expect(saved).toEqual([]);
    expect(calls.settle).toEqual([]);
  });

  it('gives the approval back failed with the rule that refused the start', async () => {
    const { port, calls } = approvals();
    const { start } = wired({ approvals: port, admin: account('admin@example.com', { twoFactor: false }) });

    const done = await start.handle(operation(approved(), as({ subjectId: ADMIN }).context));

    expect(typeOf(done.result?.error)).toBe('ActingNeedsTwoFactor');
    expect(calls.settle).toEqual([
      ['approval-1', ADMIN, { status: 'failed', error: { name: 'ActingNeedsTwoFactor', status: 422 } }, NOW],
    ]);
  });
});
