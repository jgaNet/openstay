import { Id } from '@Architecture/Domain';

import { Approval, APPROVAL_RUN_LEASE_MS } from './Approval';
import {
  ApprovalExecutedEvent,
  ApprovalFailedEvent,
  ApprovalGrantedEvent,
  ApprovalRefusedEvent,
  ApprovalRequestedEvent,
  ApprovalRetriedEvent,
  ApprovalUsedEvent,
} from './ApprovalEvents';

const at = new Date('2026-11-29T10:00:00Z');
const later = new Date('2026-11-29T10:10:00Z');
const expiresAt = new Date('2026-11-29T10:30:00Z');
const afterExpiry = new Date('2026-11-29T10:31:00Z');
const intention = { operation: 'BookStay', intentionId: 'quote-1', digest: 'abc123' };

const requested = (accountId = Id.generate(), args: Record<string, unknown> = {}) => {
  const approval = Approval.request({ accountId, ...intention, arguments: args, expiresAt, at }).data!;
  approval.pullDomainEvents();
  return { approval, accountId };
};

describe('Approval', () => {
  it('is requested for an operation on an intention, bound by its digest, and records it; never for an intention expired already', () => {
    const accountId = Id.generate();
    const asked = Approval.request({ accountId, ...intention, expiresAt, at });

    expect(asked.isSuccess()).toBe(true);
    const approval = asked.data!;
    expect(approval.status(at)).toBe('pending');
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
        clientId: null,
        operation: 'BookStay',
        intentionId: 'quote-1',
        arguments: {},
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
    const use = (
      overrides: Partial<{ by: Id; operation: string; intentionId: string; digest: string; at: Date }> = {},
    ) =>
      approval.use({
        by: accountId,
        client: null,
        operation: 'BookStay',
        intentionId: 'quote-1',
        arguments: {},
        digest: 'abc123',
        at: later,
        ...overrides,
      });

    const notGranted = use();
    expect(notGranted.isFailure() && notGranted.error.type).toBe('ApprovalNotGranted');

    approval.grant({ by: accountId, at: later });
    approval.pullDomainEvents();

    const otherOperation = use({ operation: 'CancelBooking' });
    expect(otherOperation.isFailure() && otherOperation.error.type).toBe('ApprovalMismatch');
    const changed = use({ digest: 'the-price-changed' });
    expect(changed.isFailure() && changed.error.type).toBe('ApprovalMismatch');
    // The refusal names what differs, by the names request_approval takes, so that the asker knows what to read again.
    expect(otherOperation.error?.context).toEqual({ differs: ['operation'] });
    expect(changed.error?.context).toEqual({ differs: ['digest'] });
    expect(changed.error?.message).toContain('what differs from the approval: digest');
    expect(use({ intentionId: 'payment-1', digest: 'other' }).error?.context).toEqual({
      differs: ['intentionId', 'digest'],
    });
    const stranger = use({ by: Id.generate() });
    expect(stranger.isFailure() && stranger.error.type).toBe('NotYourApproval');

    expect(use().isSuccess()).toBe(true);
    expect(approval.status(later)).toBe('granted');
    expect(approval.executing).toBe(true);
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

    // Still running a minute later; past the lease, the approval is used again unless it has expired (ADR 203).
    const running = use({ at: new Date(later.getTime() + 60_000) });
    expect(running.isFailure() && running.error.type).toBe('ApprovalAlreadyUsed');
    const expired = use({ at: afterExpiry });
    expect(expired.isFailure() && expired.error.type).toBe('ApprovalExpired');
    approval.giveBack({ by: accountId });
    const tooLate = use({ at: afterExpiry });
    expect(tooLate.isFailure() && tooLate.error.type).toBe('ApprovalExpired');
  });

  it('is used by the client that asked for it, or by the person, and by no other client of the account (ADR 203)', () => {
    const accountId = Id.generate();
    const asked = (client: { id: string; name: string } | null) => {
      const approval = Approval.request({ accountId, ...intention, client, expiresAt, at }).data!;
      approval.grant({ by: accountId, at: later });
      return approval;
    };
    const use = (approval: Approval, client: string | null) =>
      approval.use({
        by: accountId,
        client,
        operation: 'BookStay',
        intentionId: 'quote-1',
        arguments: {},
        digest: 'abc123',
        at: later,
      });

    const otherClient = use(asked({ id: 'assistant-1', name: 'Claude' }), 'assistant-2');
    expect(otherClient.isFailure() && otherClient.error.type).toBe('NotYourApproval');
    const notTheAsker = use(asked(null), 'assistant-2');
    expect(notTheAsker.isFailure() && notTheAsker.error.type).toBe('NotYourApproval');

    expect(use(asked({ id: 'assistant-1', name: 'Claude' }), 'assistant-1').isSuccess()).toBe(true);
    expect(use(asked({ id: 'assistant-1', name: 'Claude' }), null).isSuccess()).toBe(true);
    expect(use(asked(null), null).isSuccess()).toBe(true);
  });

  it('runs only on the intention and the arguments the person read, whatever digest it was asked with', () => {
    // The asker hands the digest: one computed for a thousand euros, beside the ten euros the page shows the person.
    const { approval, accountId } = requested(Id.generate(), { amount: 1000, reason: 'A night lost' });
    approval.grant({ by: accountId, at: later });
    const use = (intentionId: string, args: Record<string, unknown>) =>
      approval.use({
        by: accountId,
        client: null,
        operation: 'BookStay',
        intentionId,
        arguments: args,
        digest: 'abc123',
        at: later,
      });

    const moreMoney = use('quote-1', { amount: 100000, reason: 'A night lost' });
    expect(moreMoney.isFailure() && moreMoney.error.type).toBe('ApprovalMismatch');
    const unread = use('quote-1', { amount: 1000, reason: 'A night lost', extra: true });
    expect(unread.isFailure() && unread.error.type).toBe('ApprovalMismatch');
    const otherIntention = use('quote-2', { amount: 1000, reason: 'A night lost' });
    expect(otherIntention.isFailure() && otherIntention.error.type).toBe('ApprovalMismatch');
    expect(moreMoney.error?.context).toEqual({ differs: ['arguments'] });
    expect(otherIntention.error?.context).toEqual({ differs: ['intentionId'] });
    expect(approval.executing).toBe(false);

    // The arguments read, in any order, and one left unsaid by the operation, run.
    expect(use('quote-1', { reason: 'A night lost', amount: 1000, note: undefined }).isSuccess()).toBe(true);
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
      executedAt: null,
      failedAt: null,
      refusedAt: null,
      arguments: { amount: 1500, reason: 'A night lost' },
      result: null,
      error: null,
      version: 2,
    };
    const stored = Approval.fromSnapshot(snapshot);
    expect(stored.toSnapshot()).toEqual(snapshot);
    expect(stored.pullDomainEvents()).toEqual([]);
    expect(stored.status(later)).toBe('granted');

    expect(() => Approval.fromSnapshot({ ...snapshot, expiresAt: 'soon' })).toThrow(/expiresAt/);
  });

  it('keeps the arguments it was asked with, and announces them with the client when granted (ADR 119)', () => {
    const accountId = Id.generate();
    const approval = Approval.request({
      accountId,
      ...intention,
      operation: 'RefundBooking',
      arguments: { amount: 1500, reason: 'A night lost' },
      client: { id: 'assistant-1', name: 'Claude' },
      expiresAt,
      at,
    }).data!;
    approval.pullDomainEvents();
    expect(approval.arguments).toEqual({ amount: 1500, reason: 'A night lost' });
    expect(Approval.fromSnapshot(approval.toSnapshot()).arguments).toEqual({ amount: 1500, reason: 'A night lost' });

    approval.grant({ by: accountId, at: later });
    expect(approval.pullDomainEvents()[0]).toMatchObject({
      payload: {
        clientId: 'assistant-1',
        operation: 'RefundBooking',
        arguments: { amount: 1500, reason: 'A night lost' },
      },
    });
  });

  it('is refused by the person, for good, only while pending: nothing is granted, used or retried on it then', () => {
    const { approval, accountId } = requested();

    const stranger = approval.refuse({ by: Id.generate(), at: later });
    expect(stranger.isFailure() && stranger.error.type).toBe('NotYourApproval');
    expect(approval.refuse({ by: accountId, at: later }).isSuccess()).toBe(true);
    expect(approval.status(later)).toBe('refused');
    expect(approval.status(afterExpiry)).toBe('refused');
    expect(approval.pullDomainEvents()).toEqual([
      ApprovalRefusedEvent.set({
        approvalId: approval._id.value,
        accountId: accountId.value,
        operation: 'BookStay',
        intentionId: 'quote-1',
        at: later.toISOString(),
      }),
    ]);

    for (const tried of [
      approval.refuse({ by: accountId, at: later }),
      approval.grant({ by: accountId, at: later }),
      approval.use({
        by: accountId,
        client: null,
        operation: 'BookStay',
        intentionId: 'quote-1',
        arguments: {},
        digest: 'abc123',
        at: later,
      }),
      approval.use({
        by: accountId,
        client: null,
        operation: 'BookStay',
        intentionId: 'quote-1',
        arguments: {},
        digest: 'another',
        at: later,
      }),
      approval.retry({ by: accountId, at: later }),
    ])
      expect(tried.isFailure() && tried.error.type).toBe('ApprovalRefused');

    const granted = requested();
    granted.approval.grant({ by: granted.accountId, at: later });
    const tooLate = granted.approval.refuse({ by: granted.accountId, at: later });
    expect(tooLate.isFailure() && tooLate.error.type).toBe('ApprovalAlreadyGranted');
    const expired = requested();
    const past = expired.approval.refuse({ by: expired.accountId, at: afterExpiry });
    expect(past.isFailure() && past.error.type).toBe('ApprovalExpired');
  });

  it('is executed with the operation’s answer, once; an executed approval is used no more', () => {
    const { approval, accountId } = requested();
    const early = approval.settleExecuted({ by: accountId, result: { id: 'booking-1' }, at: later });
    expect(early.isFailure() && early.error.type).toBe('ApprovalNotGranted');

    approval.grant({ by: accountId, at: later });
    approval.use({
      by: accountId,
      client: null,
      operation: 'BookStay',
      intentionId: 'quote-1',
      arguments: {},
      digest: 'abc123',
      at: later,
    });
    approval.pullDomainEvents();
    expect(approval.settleExecuted({ by: accountId, result: { id: 'booking-1' }, at: later }).isSuccess()).toBe(true);
    expect(approval.status(later)).toBe('executed');
    expect(approval.status(afterExpiry)).toBe('executed');
    expect(approval.executing).toBe(false);
    expect(approval.toSnapshot()).toMatchObject({ executedAt: later.toISOString(), result: { id: 'booking-1' } });
    expect(approval.pullDomainEvents()).toEqual([
      ApprovalExecutedEvent.set({
        approvalId: approval._id.value,
        accountId: accountId.value,
        operation: 'BookStay',
        intentionId: 'quote-1',
        result: JSON.stringify({ id: 'booking-1' }),
        at: later.toISOString(),
      }),
    ]);

    const twice = approval.settleExecuted({ by: accountId, result: null, at: later });
    expect(twice.isFailure() && twice.error.type).toBe('ApprovalAlreadyUsed');
    const failedAfter = approval.settleFailed({
      by: accountId,
      error: { name: 'NightsAlreadyTaken', status: 422 },
      at,
    });
    expect(failedAfter.isFailure() && failedAfter.error.type).toBe('ApprovalAlreadyUsed');
    const again = approval.use({
      by: accountId,
      client: null,
      operation: 'BookStay',
      intentionId: 'quote-1',
      arguments: {},
      digest: 'abc123',
      at: later,
    });
    expect(again.isFailure() && again.error.type).toBe('ApprovalAlreadyUsed');
    expect(approval.giveBack({ by: accountId }).isSuccess()).toBe(true);
    expect(approval.status(later)).toBe('executed');
    const retried = approval.retry({ by: accountId, at: later });
    expect(retried.isFailure() && retried.error.type).toBe('ApprovalAlreadyUsed');
  });

  it('is failed by a rule’s refusal and given back; retried, it stands granted and is announced again', () => {
    const { approval, accountId } = requested(Id.generate(), { idempotencyKey: 'k-1' });
    const notGranted = approval.retry({ by: accountId, at: later });
    expect(notGranted.isFailure() && notGranted.error.type).toBe('ApprovalNotGranted');

    approval.grant({ by: accountId, at: later });
    approval.use({
      by: accountId,
      client: null,
      operation: 'BookStay',
      intentionId: 'quote-1',
      arguments: {},
      digest: 'abc123',
      at: later,
    });
    approval.pullDomainEvents();
    const refusal = { name: 'NightsAlreadyTaken', status: 422 };
    expect(approval.settleFailed({ by: accountId, error: refusal, at: later }).isSuccess()).toBe(true);
    expect(approval.status(later)).toBe('failed');
    expect(approval.executing).toBe(false);
    expect(approval.toSnapshot()).toMatchObject({ failedAt: later.toISOString(), error: refusal, usedAt: null });
    expect(approval.pullDomainEvents()).toEqual([
      ApprovalFailedEvent.set({
        approvalId: approval._id.value,
        accountId: accountId.value,
        operation: 'BookStay',
        intentionId: 'quote-1',
        error: 'NightsAlreadyTaken',
        status: 422,
        at: later.toISOString(),
      }),
    ]);
    // Said twice, by the command and by the reaction that ran it: nothing changes.
    expect(approval.settleFailed({ by: accountId, error: refusal, at: later }).isSuccess()).toBe(true);
    expect(approval.pullDomainEvents()).toEqual([]);

    // Given back: the assistant's call may use it again; a new refusal fails it again.
    expect(
      approval
        .use({
          by: accountId,
          client: null,
          operation: 'BookStay',
          intentionId: 'quote-1',
          arguments: {},
          digest: 'abc123',
          at: later,
        })
        .isSuccess(),
    ).toBe(true);
    approval.settleFailed({ by: accountId, error: { name: 'QuoteExpired', status: 422 }, at: later });
    expect(approval.toSnapshot().error).toEqual({ name: 'QuoteExpired', status: 422 });
    approval.pullDomainEvents();

    const stranger = approval.retry({ by: Id.generate(), at: later });
    expect(stranger.isFailure() && stranger.error.type).toBe('NotYourApproval');
    expect(approval.retry({ by: accountId, at: later }).isSuccess()).toBe(true);
    expect(approval.status(later)).toBe('granted');
    expect(approval.toSnapshot()).toMatchObject({ failedAt: null, error: null });
    expect(approval.pullDomainEvents()).toEqual([
      ApprovalRetriedEvent.set({
        approvalId: approval._id.value,
        accountId: accountId.value,
        clientId: null,
        operation: 'BookStay',
        intentionId: 'quote-1',
        arguments: { idempotencyKey: 'k-1' },
        at: later.toISOString(),
      }),
    ]);
    const past = approval.retry({ by: accountId, at: afterExpiry });
    expect(past.isFailure() && past.error.type).toBe('ApprovalExpired');
    expect(approval.status(afterExpiry)).toBe('expired');
  });
});

/**
 * An approval whose operation stopped (finding F06 of the production hardening audit, ADR 198, ADR 203): the process stopped after
 * `use()` was committed and before the operation settled it. Past the lease it may be used again, its operation's run key keeping
 * the operation from running twice, and the sweep recovers it; within the lease a second use stays refused.
 */
describe('An approval whose operation stopped (F06, ADR 203)', () => {
  const used = () => {
    const { approval, accountId } = requested();
    approval.grant({ by: accountId, at });
    expect(approval.use({ by: accountId, client: null, ...intention, arguments: {}, at }).isSuccess()).toBe(true);
    approval.pullDomainEvents();
    // The process stops here: neither settled nor given back.
    return { approval, accountId };
  };

  it('is used again once the person tries again, before it expires', () => {
    const { approval, accountId } = used();

    expect(approval.retry({ by: accountId, at: later }).isSuccess()).toBe(true);
    const again = approval.use({ by: accountId, client: null, ...intention, arguments: {}, at: later });

    expect(again.isSuccess()).toBe(true);
  });
  it('stays refused to a second use while its operation may still run, within the lease', () => {
    const { approval, accountId } = used();
    const soon = new Date(at.getTime() + APPROVAL_RUN_LEASE_MS - 1);

    expect(approval.stalled(soon)).toBe(false);
    const again = approval.use({ by: accountId, client: null, ...intention, arguments: {}, at: soon });
    expect(again.isFailure() && again.error.type).toBe('ApprovalAlreadyUsed');
  });

  it('is recovered past the lease: given back, and announced again while it is valid', () => {
    const { approval, accountId } = used();
    const stopped = new Date(at.getTime() + APPROVAL_RUN_LEASE_MS);

    expect(approval.recover({ at: new Date(stopped.getTime() - 1) }).isSuccess()).toBe(true);
    expect(approval.executing).toBe(true);
    expect(approval.pullDomainEvents()).toEqual([]);

    expect(approval.stalled(stopped)).toBe(true);
    expect(approval.recover({ at: stopped }).isSuccess()).toBe(true);
    expect(approval.executing).toBe(false);
    expect(approval.status(stopped)).toBe('granted');
    expect(approval.pullDomainEvents()).toEqual([
      ApprovalRetriedEvent.set({
        approvalId: approval._id.value,
        accountId: accountId.value,
        clientId: null,
        operation: 'BookStay',
        intentionId: 'quote-1',
        arguments: {},
        at: stopped.toISOString(),
      }),
    ]);
    expect(approval.use({ by: accountId, client: null, ...intention, arguments: {}, at: stopped }).isSuccess()).toBe(
      true,
    );
  });

  it('is given back and announced to nobody once it has expired', () => {
    const { approval } = used();

    expect(approval.recover({ at: afterExpiry }).isSuccess()).toBe(true);
    expect(approval.executing).toBe(false);
    expect(approval.status(afterExpiry)).toBe('expired');
    expect(approval.pullDomainEvents()).toEqual([]);
  });

  it('is settled executed by the sweep when its operation’s run is recorded', () => {
    const { approval, accountId } = used();

    expect(approval.settleExecuted({ by: accountId, result: null, at: afterExpiry }).isSuccess()).toBe(true);
    expect(approval.status(afterExpiry)).toBe('executed');
  });
});
