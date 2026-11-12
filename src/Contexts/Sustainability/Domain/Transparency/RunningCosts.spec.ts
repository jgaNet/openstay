import { RunningCosts } from './RunningCosts';
import { RunningCostsSetEvent } from './RunningCostsEvents';

const decision = { adminId: 'admin-1', at: '2026-11-02T09:00:00.000Z' };

describe('RunningCosts (feature 82)', () => {
  it('is entered for a month and records that it was set, with the amount in cents', () => {
    const entered = RunningCosts.create({ month: '2026-10', amount: 50000, ...decision });

    expect(entered.isSuccess()).toBe(true);
    if (entered.isFailure()) return;
    expect(entered.data.toSnapshot()).toMatchObject({ month: '2026-10', amount: 50000, version: 0 });
    const events = entered.data.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(RunningCostsSetEvent);
    expect(events[0].payload).toEqual({ month: '2026-10', amount: 50000, adminId: 'admin-1', at: decision.at });
  });

  it('accepts 0 and refuses an amount that is not a whole number of cents, 0 or more', () => {
    expect(RunningCosts.create({ month: '2026-10', amount: 0, ...decision }).isSuccess()).toBe(true);
    for (const amount of [-1, 1.5, Number.NaN]) {
      const refused = RunningCosts.create({ month: '2026-10', amount, ...decision });
      expect(refused.isFailure()).toBe(true);
      if (refused.isSuccess()) return;
      expect(refused.error.type).toBe('InvalidRunningCosts');
    }
  });

  it('replaces the amount of its month and records that it was set again', () => {
    const entered = RunningCosts.create({ month: '2026-10', amount: 50000, ...decision });
    if (entered.isFailure()) throw new Error('should be entered');
    entered.data.pullDomainEvents();

    const replaced = entered.data.replace({ amount: 12000, adminId: 'admin-2', at: '2026-11-03T09:00:00.000Z' });
    expect(replaced.isSuccess()).toBe(true);
    expect(entered.data.amount).toBe(12000);
    const events = entered.data.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0].payload).toEqual({
      month: '2026-10',
      amount: 12000,
      adminId: 'admin-2',
      at: '2026-11-03T09:00:00.000Z',
    });
  });

  it('keeps its amount unchanged when a replacement is refused', () => {
    const entered = RunningCosts.create({ month: '2026-10', amount: 50000, ...decision });
    if (entered.isFailure()) throw new Error('should be entered');

    expect(entered.data.replace({ amount: -5, ...decision }).isFailure()).toBe(true);
    expect(entered.data.amount).toBe(50000);
  });

  it('is rebuilt from storage without recording anything', () => {
    const rebuilt = RunningCosts.fromSnapshot({ id: 'c-1', version: 3, month: '2026-09', amount: 700 });

    expect(rebuilt.toSnapshot()).toEqual({ id: 'c-1', version: 3, month: '2026-09', amount: 700 });
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });
});
