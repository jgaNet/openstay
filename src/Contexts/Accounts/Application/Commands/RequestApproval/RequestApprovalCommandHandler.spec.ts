import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { Id, Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';

import { Approval } from '@Contexts/Accounts/Domain/Approval/Approval';
import { IApprovals } from '@Contexts/Accounts/Application/Ports/IApprovals';
import { GrantApprovalCommandEvent } from '@Contexts/Accounts/Application/Commands/GrantApproval/GrantApprovalCommandEvent';
import { GrantApprovalCommandHandler } from '@Contexts/Accounts/Application/Commands/GrantApproval/GrantApprovalCommandHandler';

import { RequestApprovalCommandEvent } from './RequestApprovalCommandEvent';
import { RequestApprovalCommandHandler, RequestedApproval } from './RequestApprovalCommandHandler';

/**
 * An approval through the handlers (ADR 100): asked by a signed-in caller for an intention still valid, answered with the page
 * where the person grants it; granted by that person alone, once; an expiry that is not a time is refused by name.
 */
const at = () => new Date('2026-11-29T10:00:00Z');
const page = (id: string) => `https://app.openstay.example/approvals/${id}`;

function approvalsInMemory(): IApprovals & { all: Approval[] } {
  const all: Approval[] = [];
  return {
    all,
    async findById(id) {
      return all.find(approval => approval._id.value === id) ?? null;
    },
    async save(approval) {
      if (!all.includes(approval)) all.push(approval);
      return Result.ok();
    },
  };
}

const as = (subjectId?: string) =>
  new ExecutionContext({
    traceId: 'trace',
    auth: subjectId ? { subjectId, role: 'USER' } : {},
    eventBus: new InMemoryEventBus({ eventEmitter: new EventEmitter() }),
  });

const ask = (expiresAt = '2026-11-29T10:30:00Z') =>
  RequestApprovalCommandEvent.set({ operation: 'BookStay', intentionId: 'quote-1', digest: 'abc', expiresAt });

describe('RequestApprovalCommandHandler and GrantApprovalCommandHandler', () => {
  it('asks the signed-in account for an approval and answers its id, the page and the expiry', async () => {
    const ana = Id.generate().value;
    const approvals = approvalsInMemory();
    const requested = await new RequestApprovalCommandHandler(approvals, at, page).execute(ask(), as(ana));

    expect(requested.isSuccess()).toBe(true);
    const answer = requested.data as RequestedApproval;
    expect(answer).toEqual({
      id: approvals.all[0]._id.value,
      approveUrl: page(approvals.all[0]._id.value),
      expiresAt: '2026-11-29T10:30:00.000Z',
    });
    expect(approvals.all[0].accountId.value).toBe(ana);
    expect(approvals.all[0].status(at())).toBe('requested');
  });

  it('refuses an anonymous caller, an expiry that is not a time, and an intention expired already', async () => {
    const handler = new RequestApprovalCommandHandler(approvalsInMemory(), at, page);
    const anonymous = await handler.execute(ask(), as());
    expect(anonymous.isFailure() && anonymous.error.type).toBe('NotAllowed');
    const unreadable = await handler.execute(ask('soon'), as(Id.generate().value));
    expect(unreadable.isFailure() && unreadable.error.type).toBe('InvalidApprovalExpiry');
    const stale = await handler.execute(ask('2026-11-29T09:00:00Z'), as(Id.generate().value));
    expect(stale.isFailure() && stale.error.type).toBe('ApprovalExpired');
  });

  it('is granted by its account once; a stranger, a second grant and an unknown id are refused by name', async () => {
    const ana = Id.generate().value;
    const approvals = approvalsInMemory();
    const { id } = (await new RequestApprovalCommandHandler(approvals, at, page).execute(ask(), as(ana)))
      .data as RequestedApproval;
    const grant = new GrantApprovalCommandHandler(approvals, at);

    const stranger = await grant.execute(GrantApprovalCommandEvent.set({ approvalId: id }), as(Id.generate().value));
    expect(stranger.isFailure() && stranger.error.type).toBe('NotYourApproval');

    expect((await grant.execute(GrantApprovalCommandEvent.set({ approvalId: id }), as(ana))).isSuccess()).toBe(true);
    expect(approvals.all[0].status(at())).toBe('granted');

    const twice = await grant.execute(GrantApprovalCommandEvent.set({ approvalId: id }), as(ana));
    expect(twice.isFailure() && twice.error.type).toBe('ApprovalAlreadyGranted');
    const unknown = await grant.execute(GrantApprovalCommandEvent.set({ approvalId: 'nope' }), as(ana));
    expect(unknown.isFailure() && unknown.error.type).toBe('NotFound');
  });
});
