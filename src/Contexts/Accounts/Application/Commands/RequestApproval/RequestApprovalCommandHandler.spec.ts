import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { Id, Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';

import { Approval } from '@Contexts/Accounts/Domain/Approval/Approval';
import { IApprovals } from '@Contexts/Accounts/Application/Ports/IApprovals';
import { GrantApprovalCommandEvent } from '@Contexts/Accounts/Application/Commands/GrantApproval/GrantApprovalCommandEvent';
import { GrantApprovalCommandHandler } from '@Contexts/Accounts/Application/Commands/GrantApproval/GrantApprovalCommandHandler';
import { RefuseApprovalCommandEvent } from '@Contexts/Accounts/Application/Commands/RefuseApproval/RefuseApprovalCommandEvent';
import { RefuseApprovalCommandHandler } from '@Contexts/Accounts/Application/Commands/RefuseApproval/RefuseApprovalCommandHandler';
import { RetryApprovalCommandEvent } from '@Contexts/Accounts/Application/Commands/RetryApproval/RetryApprovalCommandEvent';
import { RetryApprovalCommandHandler } from '@Contexts/Accounts/Application/Commands/RetryApproval/RetryApprovalCommandHandler';
import { GetApprovalQueryHandler } from '@Contexts/Accounts/Application/Queries/GetApproval/GetApprovalQueryHandler';
import { ApprovalView } from '@Contexts/Accounts/Domain/Approval/ApprovalReadModels';

import { RequestApprovalCommandEvent } from './RequestApprovalCommandEvent';
import { RequestApprovalCommandHandler, RequestedApproval } from './RequestApprovalCommandHandler';

/**
 * An approval through the handlers (ADR 100): asked by a signed-in caller for an intention still valid, answered with the page
 * where the person grants it; granted by that person alone, once; an expiry that is not a time is refused by name.
 */
const at = () => new Date('2026-11-29T10:00:00Z');
const page = (id: string) => `https://app.akoste.example/approvals/${id}`;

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
    async findStalled() {
      return [];
    },
  };
}

const as = (subjectId?: string) =>
  new ExecutionContext({
    traceId: 'trace',
    auth: subjectId ? { subjectId, role: 'USER' } : {},
    eventBus: new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() }),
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
      status: 'pending',
    });
    expect(approvals.all[0].accountId.value).toBe(ana);
    expect(approvals.all[0].status(at())).toBe('pending');
    expect(approvals.all[0].arguments).toEqual({});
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

  it('is granted, refused or retried by the person alone, never by a client acting for them (ADR 104)', async () => {
    const ana = Id.generate().value;
    const approvals = approvalsInMemory();
    const { id } = (await new RequestApprovalCommandHandler(approvals, at, page).execute(ask(), as(ana)))
      .data as RequestedApproval;
    const agent = new ExecutionContext({
      traceId: 'trace',
      auth: { subjectId: ana, role: 'USER', clientId: 'assistant-1', clientName: 'Assistant' },
      eventBus: new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() }),
    });

    const granted = await new GrantApprovalCommandHandler(approvals, at).execute(
      GrantApprovalCommandEvent.set({ approvalId: id }),
      agent,
    );
    expect(granted.isFailure() && granted.error.type).toBe('PersonRequired');
    const refused = await new RefuseApprovalCommandHandler(approvals, at).execute(
      RefuseApprovalCommandEvent.set({ approvalId: id }),
      agent,
    );
    expect(refused.isFailure() && refused.error.type).toBe('PersonRequired');
    const retried = await new RetryApprovalCommandHandler(approvals, at).execute(
      RetryApprovalCommandEvent.set({ approvalId: id }),
      agent,
    );
    expect(retried.isFailure() && retried.error.type).toBe('PersonRequired');
    expect(approvals.all[0].status(at())).toBe('pending');
  });

  it('waits a day at most, whatever expiry the asker gives (ADR 155)', async () => {
    const approvals = approvalsInMemory();
    const requested = await new RequestApprovalCommandHandler(approvals, at, page).execute(
      ask('2027-03-01T00:00:00Z'),
      as(Id.generate().value),
    );

    expect((requested.data as RequestedApproval).expiresAt).toBe('2026-11-30T10:00:00.000Z');
    expect(approvals.all[0].status(new Date('2026-11-30T09:59:59Z'))).toBe('pending');
    expect(approvals.all[0].status(new Date('2026-11-30T10:00:01Z'))).toBe('expired');
  });

  it('is granted, refused or retried by the person alone, never by an administrator acting as them (ADR 155)', async () => {
    const ana = Id.generate().value;
    const approvals = approvalsInMemory();
    const { id } = (await new RequestApprovalCommandHandler(approvals, at, page).execute(ask(), as(ana)))
      .data as RequestedApproval;
    const acting = new ExecutionContext({
      traceId: 'trace',
      auth: { subjectId: ana, role: 'USER', actingAdministratorId: 'admin-1' },
      eventBus: new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() }),
    });

    const granted = await new GrantApprovalCommandHandler(approvals, at).execute(
      GrantApprovalCommandEvent.set({ approvalId: id }),
      acting,
    );
    expect(granted.isFailure() && granted.error.type).toBe('NotWhileActingAs');
    const refused = await new RefuseApprovalCommandHandler(approvals, at).execute(
      RefuseApprovalCommandEvent.set({ approvalId: id }),
      acting,
    );
    expect(refused.isFailure() && refused.error.type).toBe('NotWhileActingAs');
    expect(approvals.all[0].status(at())).toBe('pending');
  });

  it('stores the arguments it is asked with (ADR 119)', async () => {
    const approvals = approvalsInMemory();
    const asked = RequestApprovalCommandEvent.set({
      operation: 'RefundBooking',
      intentionId: 'booking-1',
      digest: 'abc',
      expiresAt: '2026-11-29T10:30:00Z',
      arguments: { amount: 1500, reason: 'A night lost' },
    });
    expect(
      (
        await new RequestApprovalCommandHandler(approvals, at, page).execute(asked, as(Id.generate().value))
      ).isSuccess(),
    ).toBe(true);
    expect(approvals.all[0].arguments).toEqual({ amount: 1500, reason: 'A night lost' });
  });

  it('is refused by its account while pending, for good, and retried only once failed or granted (ADR 119)', async () => {
    const ana = Id.generate().value;
    const approvals = approvalsInMemory();
    const request = new RequestApprovalCommandHandler(approvals, at, page);
    const refuse = new RefuseApprovalCommandHandler(approvals, at);
    const retry = new RetryApprovalCommandHandler(approvals, at);
    const grant = new GrantApprovalCommandHandler(approvals, at);

    const { id } = (await request.execute(ask(), as(ana))).data as RequestedApproval;
    const stranger = await refuse.execute(RefuseApprovalCommandEvent.set({ approvalId: id }), as(Id.generate().value));
    expect(stranger.isFailure() && stranger.error.type).toBe('NotYourApproval');
    const early = await retry.execute(RetryApprovalCommandEvent.set({ approvalId: id }), as(ana));
    expect(early.isFailure() && early.error.type).toBe('ApprovalNotGranted');

    expect((await refuse.execute(RefuseApprovalCommandEvent.set({ approvalId: id }), as(ana))).isSuccess()).toBe(true);
    expect(approvals.all[0].status(at())).toBe('refused');
    const granted = await grant.execute(GrantApprovalCommandEvent.set({ approvalId: id }), as(ana));
    expect(granted.isFailure() && granted.error.type).toBe('ApprovalRefused');
    const unknown = await refuse.execute(RefuseApprovalCommandEvent.set({ approvalId: 'nope' }), as(ana));
    expect(unknown.isFailure() && unknown.error.type).toBe('NotFound');

    const second = (await request.execute(ask(), as(ana))).data as RequestedApproval;
    await grant.execute(GrantApprovalCommandEvent.set({ approvalId: second.id }), as(ana));
    const approval = approvals.all[1];
    approval.use({
      by: new Id(ana),
      client: null,
      operation: 'BookStay',
      intentionId: 'quote-1',
      arguments: {},
      digest: 'abc',
      at: at(),
    });
    approval.settleFailed({ by: new Id(ana), error: { name: 'NightsAlreadyTaken', status: 422 }, at: at() });
    expect(approval.status(at())).toBe('failed');
    expect((await retry.execute(RetryApprovalCommandEvent.set({ approvalId: second.id }), as(ana))).isSuccess()).toBe(
      true,
    );
    expect(approval.status(at())).toBe('granted');
    const late = await refuse.execute(RefuseApprovalCommandEvent.set({ approvalId: second.id }), as(ana));
    expect(late.isFailure() && late.error.type).toBe('ApprovalAlreadyGranted');
  });

  it('reads one approval of the caller’s; another account’s is not found', async () => {
    const ana = Id.generate().value;
    const views: Record<string, ApprovalView> = {};
    const queries = {
      async findViewsOf() {
        return Object.values(views);
      },
      async findViewOf(approvalId: string, accountId: string) {
        const view = views[approvalId];
        return view && accountId === ana ? view : null;
      },
    };
    views['a-1'] = { id: 'a-1', status: 'pending' } as ApprovalView;
    const read = new GetApprovalQueryHandler(queries, at);

    const mine = await read.execute({ approvalId: 'a-1' }, as(ana));
    expect(mine.isSuccess() && mine.data.status).toBe('pending');
    const theirs = await read.execute({ approvalId: 'a-1' }, as(Id.generate().value));
    expect(theirs.isFailure() && theirs.error.type).toBe('NotFound');
    const anonymous = await read.execute({ approvalId: 'a-1' }, as());
    expect(anonymous.isFailure() && anonymous.error.type).toBe('NotAllowed');
  });
});
