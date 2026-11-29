import { Id } from '@Architecture/Domain';

import { Approval } from './Approval';
import { ApprovalGrantedEvent, ApprovalRequestedEvent, ApprovalUsedEvent } from './ApprovalEvents';

const at = new Date('2026-11-29T10:00:00Z');
const later = new Date('2026-11-29T10:10:00Z');
const expiresAt = new Date('2026-11-29T10:30:00Z');
const afterExpiry = new Date('2026-11-29T10:31:00Z');
const intention = { operation: 'BookStay', intentionId: 'quote-1', digest: 'abc123' };

const requested = (accountId = Id.generate()) => {
  const approval = Approval.request({ accountId, ...intention, expiresAt, at }).data!;
  approval.pullDomainEvents();
  return { approval, accountId };
};

describe('Approval', () => {
  it('is requested for an operation on an intention, bound by its digest, and records it; never for an intention expired already', () => {
    const accountId = Id.generate();
    const asked = Approval.request({ accountId, ...intention, expiresAt, at });

    expect(asked.isSuccess()).toBe(true);
    const approval = asked.data!;
    expect(approval.status(at)).toBe('requested');
    expect(approval.pullDomainEvents()).toEqual([
      ApprovalRequestedEvent.set({
        approvalId: approval._id.value,
        accountId: accountId.value,
        operation: 'BookStay',
        intentionId: 'quote-1',
        clientId: null,
        expiresAt: expiresAt.toISOString(),
      }),
    ]);
    expect(approval.client).toBeNull();

    // Asked by a client acting for the account (ADR 104): the approval keeps who asked, and says so.
    const byAgent = Approval.request({
      accountId,
      ...intention,
      client: { id: 'assistant-1', name: 'Claude' },
      expiresAt,
      at,
    }).data!;
    expect(byAgent.client).toEqual({ id: 'assistant-1', name: 'Claude' });
    expect(byAgent.pullDomainEvents()[0]).toMatchObject({ payload: { clientId: 'assistant-1' } });
    expect(Approval.fromSnapshot(byAgent.toSnapshot()).client).toEqual({ id: 'assistant-1', name: 'Claude' });

    const stale = Approval.request({ accountId, ...intention, expiresAt: at, at });
    expect(stale.isFailure() && stale.error.type).toBe('ApprovalExpired');
  });

  it('is granted by its account once, before its expiry, and by nobody else', () => {
    const { approval, accountId } = requested();

    const stranger = approval.grant({ by: Id.generate(), at: later });
    expect(stranger.isFailure() && stranger.error.type).toBe('NotYourApproval');

    expect(approval.grant({ by: accountId, at: later }).isSuccess()).toBe(true);
    expect(approval.status(later)).toBe('granted');
    expect(approval.pullDomainEvents()).toEqual([
      ApprovalGrantedEvent.set({
        approvalId: approval._id.value,
        accountId: accountId.value,
        operation: 'BookStay',
        intentionId: 'quote-1',
        at: later.toISOString(),
      }),
    ]);

    const twice = approval.grant({ by: accountId, at: later });
    expect(twice.isFailure() && twice.error.type).toBe('ApprovalAlreadyGranted');

    const late = requested();
    const expired = late.approval.grant({ by: late.accountId, at: afterExpiry });
    expect(expired.isFailure() && expired.error.type).toBe('ApprovalExpired');
    expect(late.approval.status(afterExpiry)).toBe('expired');
  });

  it('is used once, by its account, for the operation and the digest approved, while valid; a refused operation gives it back', () => {
    const { approval, accountId } = requested();
    const use = (overrides: Partial<{ by: Id; operation: string; digest: string; at: Date }> = {}) =>
      approval.use({ by: accountId, operation: 'BookStay', digest: 'abc123', at: later, ...overrides });

    const notGranted = use();
    expect(notGranted.isFailure() && notGranted.error.type).toBe('ApprovalNotGranted');

    approval.grant({ by: accountId, at: later });
    approval.pullDomainEvents();

    const otherOperation = use({ operation: 'CancelBooking' });
    expect(otherOperation.isFailure() && otherOperation.error.type).toBe('ApprovalMismatch');
    const changed = use({ digest: 'the-price-changed' });
    expect(changed.isFailure() && changed.error.type).toBe('ApprovalMismatch');
    const stranger = use({ by: Id.generate() });
    expect(stranger.isFailure() && stranger.error.type).toBe('NotYourApproval');

    expect(use().isSuccess()).toBe(true);
    expect(approval.status(later)).toBe('used');
    expect(approval.pullDomainEvents()).toEqual([
      ApprovalUsedEvent.set({
        approvalId: approval._id.value,
        accountId: accountId.value,
        operation: 'BookStay',
        intentionId: 'quote-1',
        at: later.toISOString(),
      }),
    ]);
    const twice = use();
    expect(twice.isFailure() && twice.error.type).toBe('ApprovalAlreadyUsed');

    expect(approval.giveBack({ by: accountId }).isSuccess()).toBe(true);
    expect(approval.status(later)).toBe('granted');
    expect(use().isSuccess()).toBe(true);

    const expired = use({ at: afterExpiry });
    expect(expired.isFailure() && expired.error.type).toBe('ApprovalAlreadyUsed');
    approval.giveBack({ by: accountId });
    const tooLate = use({ at: afterExpiry });
    expect(tooLate.isFailure() && tooLate.error.type).toBe('ApprovalExpired');
  });

  it('is rebuilt from storage without recording anything, and throws on a time it cannot read', () => {
    const snapshot = {
      id: Id.generate().value,
      accountId: Id.generate().value,
      operation: 'BookStay',
      intentionId: 'quote-1',
      digest: 'abc123',
      clientId: 'assistant-1',
      clientName: null,
      requestedAt: at.toISOString(),
      expiresAt: expiresAt.toISOString(),
      grantedAt: later.toISOString(),
      usedAt: null,
      version: 2,
    };
    const stored = Approval.fromSnapshot(snapshot);
    expect(stored.toSnapshot()).toEqual(snapshot);
    expect(stored.pullDomainEvents()).toEqual([]);
    expect(stored.status(later)).toBe('granted');

    expect(() => Approval.fromSnapshot({ ...snapshot, expiresAt: 'soon' })).toThrow(/expiresAt/);
  });
});
