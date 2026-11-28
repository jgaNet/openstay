import { PayoutPause } from './PayoutPause';
import { PayoutsPausedEvent, PayoutsResumedEvent } from './PayoutPauseEvents';

const AT = '2026-11-13T10:00:00.000Z';

describe('PayoutPause', () => {
  it('starts not paused, and pausing records PayoutsPaused with the reason', () => {
    const pause = PayoutPause.initial();
    expect(pause.paused).toBe(false);

    const paused = pause.pause({ reason: 'wrong accounts', adminId: 'admin', at: AT });
    expect(paused.isSuccess()).toBe(true);
    expect(pause.toSnapshot()).toMatchObject({ paused: true, since: AT, reason: 'wrong accounts' });
    expect(pause.pullDomainEvents()).toEqual([expect.any(PayoutsPausedEvent)]);
  });

  it('refuses pausing while paused and resuming when not paused', () => {
    const pause = PayoutPause.initial();
    const early = pause.resume({ adminId: 'admin', at: AT });
    expect(early.isFailure() && early.error.type).toBe('PayoutsNotPaused');

    pause.pause({ reason: 'incident', adminId: 'admin', at: AT });
    const again = pause.pause({ reason: 'again', adminId: 'admin', at: AT });
    expect(again.isFailure() && again.error.type).toBe('PayoutsAlreadyPaused');
  });

  it('refuses a reason that is not 1 to 500 characters', () => {
    for (const reason of ['', 'x'.repeat(501), undefined, 3]) {
      const refused = PayoutPause.initial().pause({ reason, adminId: 'admin', at: AT });
      expect(refused.isFailure() && refused.error.type).toBe('InvalidPauseReason');
    }
    expect(
      PayoutPause.initial()
        .pause({ reason: 'x'.repeat(500), adminId: 'admin', at: AT })
        .isSuccess(),
    ).toBe(true);
  });

  it('resumes, records PayoutsResumed and forgets the reason; a snapshot rebuilds it and records nothing', () => {
    const pause = PayoutPause.initial();
    pause.pause({ reason: 'incident', adminId: 'admin', at: AT });
    pause.pullDomainEvents();

    expect(pause.resume({ adminId: 'admin', at: AT }).isSuccess()).toBe(true);
    expect(pause.toSnapshot()).toMatchObject({ paused: false, since: null, reason: null });
    expect(pause.pullDomainEvents()).toEqual([expect.any(PayoutsResumedEvent)]);

    const rebuilt = PayoutPause.fromSnapshot(pause.toSnapshot());
    expect(rebuilt.paused).toBe(false);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });
});
