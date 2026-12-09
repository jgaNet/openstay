import { PendingSignIns } from './pendingSignIns';

describe('The sign-ins waiting for their second factor (ADR 137)', () => {
  it('holds the first step of an interaction until it is dropped', () => {
    const pending = new PendingSignIns();
    pending.hold('uid-1', { email: 'ana@example.com', password: 'a-long-password' });
    expect(pending.of('uid-1')).toEqual({ email: 'ana@example.com', password: 'a-long-password' });
    expect(pending.of('uid-2')).toBeUndefined();
    pending.drop('uid-1');
    expect(pending.of('uid-1')).toBeUndefined();
  });

  it('forgets a first step past its time', () => {
    let now = 0;
    const pending = new PendingSignIns(1_000, 10, () => now);
    pending.hold('uid-1', { email: 'ana@example.com', password: 'a-long-password' });
    now = 999;
    expect(pending.of('uid-1')).toBeDefined();
    now = 1_000;
    expect(pending.of('uid-1')).toBeUndefined();
  });

  it('drops the oldest past its limit', () => {
    const pending = new PendingSignIns(60_000, 2);
    pending.hold('uid-1', { email: 'a@example.com', password: 'p' });
    pending.hold('uid-2', { email: 'b@example.com', password: 'p' });
    pending.hold('uid-3', { email: 'c@example.com', password: 'p' });
    expect(pending.of('uid-1')).toBeUndefined();
    expect(pending.of('uid-2')).toBeDefined();
    expect(pending.of('uid-3')).toBeDefined();
  });
});
