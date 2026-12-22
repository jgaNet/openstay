import { ProviderRequest, ProviderRequestSnapshot } from './ProviderRequest';

const NOW = new Date('2026-12-22T10:00:00.000Z');
const request = (snapshot: Partial<ProviderRequestSnapshot> = {}) =>
  ProviderRequest.fromSnapshot({
    key: 'refund:1',
    version: 3,
    outcome: 'held',
    held: true,
    releasedBy: null,
    releasedAt: null,
    ...snapshot,
  });

describe('ProviderRequest (ADR 206)', () => {
  it('is released when it is held, and records who released it and when', () => {
    const held = request();
    expect(held.releaseHeld({ adminId: 'admin-1', at: NOW }).isSuccess()).toBe(true);

    expect(held.toSnapshot()).toMatchObject({
      outcome: 'released',
      held: false,
      releasedBy: 'admin-1',
      releasedAt: NOW.toISOString(),
    });
    expect(held.pullDomainEvents().map(event => [event.name, event.payload])).toEqual([
      ['ProviderRequestReleasedEvent', { key: 'refund:1', adminId: 'admin-1', at: NOW.toISOString() }],
    ]);
  });

  it('refuses to release a request that is not held: still asked under its key, or answered (ProviderRequestNotHeld)', () => {
    for (const outcome of ['ambiguous', 'succeeded', 'refused'] as const) {
      const notHeld = request({ outcome, held: false });
      expect(notHeld.releaseHeld({ adminId: 'admin-1', at: NOW }).error).toMatchObject({
        type: 'ProviderRequestNotHeld',
      });
      expect(notHeld.pullDomainEvents()).toEqual([]);
    }
  });

  it('is read from the journal with its key, and throws on a row without one', () => {
    expect(() => request({ key: '' })).toThrow();
  });
});
