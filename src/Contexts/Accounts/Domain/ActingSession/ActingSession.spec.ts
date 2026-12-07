import { Id } from '@Architecture/Domain';

import { ActingSession } from './ActingSession';
import { ActingEndedEvent, ActingStartedEvent } from './ActingSessionEvents';

/**
 * An administrator acting as an account (ADR 124): the session holds the guards it is started under — two-factor authentication,
 * a reason of 10 to 500 characters, never as another administrator, one open session at a time — lasts an hour, and is ended once
 * by the administrator who started it.
 */
const AT = new Date('2026-12-07T10:00:00.000Z');
const REASON = 'Add the settings to the example listings, at the owner’s request';
const ALLOWED = { administratorHasTwoFactor: true, accountIsAdministrator: false, alreadyActing: false };

const administratorId = new Id('admin-1');
const accountId = new Id('account-1');
const start = (overrides: { reason?: string; guards?: Partial<typeof ALLOWED>; at?: Date } = {}) =>
  ActingSession.startActing({
    administratorId,
    accountId,
    reason: overrides.reason ?? REASON,
    at: overrides.at ?? AT,
    guards: { ...ALLOWED, ...overrides.guards },
  });
const typeOf = (error: unknown) => (error as { type?: string }).type;

describe('ActingSession', () => {
  it('starts for an hour from the given time, with the reason trimmed, and records ActingStarted', () => {
    const started = start({ reason: `  ${REASON}  ` });

    expect(started.isSuccess()).toBe(true);
    const session = started.data!;
    expect(session.toSnapshot()).toEqual({
      id: session._id.value,
      administratorId: 'admin-1',
      accountId: 'account-1',
      reason: REASON,
      startedAt: '2026-12-07T10:00:00.000Z',
      endsAt: '2026-12-07T11:00:00.000Z',
      endedAt: null,
      version: 0,
    });
    expect(session.pullDomainEvents()).toEqual([
      ActingStartedEvent.set({
        sessionId: session._id.value,
        administratorId: 'admin-1',
        accountId: 'account-1',
        reason: REASON,
        startedAt: '2026-12-07T10:00:00.000Z',
        endsAt: '2026-12-07T11:00:00.000Z',
      }),
    ]);
  });

  it('is refused ActingNeedsTwoFactor when the administrator’s own account has no two-factor authentication', () => {
    expect(typeOf(start({ guards: { administratorHasTwoFactor: false } }).error)).toBe('ActingNeedsTwoFactor');
  });

  it('is refused InvalidActingReason for a reason shorter than 10 or longer than 500 characters once trimmed', () => {
    expect(typeOf(start({ reason: '   too short   ' }).error)).toBe('InvalidActingReason');
    expect(typeOf(start({ reason: '' }).error)).toBe('InvalidActingReason');
    expect(typeOf(start({ reason: 'x'.repeat(501) }).error)).toBe('InvalidActingReason');
    expect(start({ reason: 'x'.repeat(10) }).isSuccess()).toBe(true);
    expect(start({ reason: 'x'.repeat(500) }).isSuccess()).toBe(true);
  });

  it('is refused CannotActAsAnAdministrator for an administrator’s account', () => {
    expect(typeOf(start({ guards: { accountIsAdministrator: true } }).error)).toBe('CannotActAsAnAdministrator');
  });

  it('is refused AlreadyActing while the administrator has another session open', () => {
    expect(typeOf(start({ guards: { alreadyActing: true } }).error)).toBe('AlreadyActing');
  });

  it('is open until its hour is over, and closed from then on', () => {
    const session = start().data!;

    expect(session.isOpenAt(new Date('2026-12-07T10:59:59.999Z'))).toBe(true);
    expect(session.isOpenAt(new Date('2026-12-07T11:00:00.000Z'))).toBe(false);
  });

  it('is ended by the administrator who started it, once, and records ActingEnded with the reason', () => {
    const session = start().data!;
    session.pullDomainEvents();
    const at = new Date('2026-12-07T10:20:00.000Z');

    expect(session.endActing({ by: new Id('admin-1'), at }).isSuccess()).toBe(true);
    expect(session.isOpenAt(at)).toBe(false);
    expect(session.endedAt).toEqual(at);
    expect(session.pullDomainEvents()).toEqual([
      ActingEndedEvent.set({
        sessionId: session._id.value,
        administratorId: 'admin-1',
        accountId: 'account-1',
        reason: REASON,
        endedAt: '2026-12-07T10:20:00.000Z',
      }),
    ]);

    const again = session.endActing({ by: new Id('admin-1'), at: new Date('2026-12-07T10:30:00.000Z') });
    expect(typeOf(again.error)).toBe('ActingSessionEnded');
    expect(session.pullDomainEvents()).toEqual([]);
  });

  it('is refused NotYourActingSession to another administrator, and ActingSessionEnded past its hour', () => {
    const session = start().data!;

    expect(typeOf(session.endActing({ by: new Id('admin-2'), at: AT }).error)).toBe('NotYourActingSession');
    expect(typeOf(session.endActing({ by: new Id('admin-1'), at: new Date('2026-12-07T11:00:00.000Z') }).error)).toBe(
      'ActingSessionEnded',
    );
  });

  it('is rebuilt from its snapshot as it was, recording nothing, and throws on corrupted data', () => {
    const session = start().data!;
    session.endActing({ by: new Id('admin-1'), at: new Date('2026-12-07T10:20:00.000Z') });
    const snapshot = { ...session.toSnapshot(), version: 2 };

    const rebuilt = ActingSession.fromSnapshot(snapshot);
    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(rebuilt.pullDomainEvents()).toEqual([]);

    expect(() => ActingSession.fromSnapshot({ ...snapshot, reason: 'short' })).toThrow();
    expect(() => ActingSession.fromSnapshot({ ...snapshot, endsAt: 'not a time' })).toThrow();
  });
});
