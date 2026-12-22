import { EventEmitter } from 'events';

import { CommandHandler, EventHandler, ExecutionContext, OperationStatus } from '@Architecture/Application';
import { CommandEvent, Id, IResult, Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';

import { Approval, APPROVAL_RUN_LEASE_MS } from '@Contexts/Accounts/Domain/Approval/Approval';
import { ApprovalRetriedEvent } from '@Contexts/Accounts/Domain/Approval/ApprovalEvents';
import { PostgresApprovalRuns } from '@Contexts/Accounts/Infrastructure/PostgresApprovalRuns';
import { PostgresApprovals } from '@Contexts/Accounts/Infrastructure/PostgresApprovals';
import { PostgresApprovalUses } from '@Contexts/Accounts/Infrastructure/PostgresApprovalUses';

import { RecoverStalledApprovalsCommandEvent } from './RecoverStalledApprovalsCommandEvent';
import { RecoverStalledApprovalsCommandHandler } from './RecoverStalledApprovalsCommandHandler';

/**
 * An approval whose operation stopped, in the database (finding F06, ADR 203). The process is stopped by not going on: after the use
 * of the approval, before the operation's command committed (the operation never ran), and after it committed, before the approval
 * was settled (it ran). The operation is a command of another context's shape, that runs on the approval under its run key.
 */
const T0 = new Date('2027-01-10T10:00:00.000Z');
const minutes = (count: number) => new Date(T0.getTime() + count * 60_000);

class Book extends CommandEvent<{ approvalId?: string }> {}

/** An operation that runs on an approval, once under its key, and counts its effects in a table of its own. */
class BookHandler extends CommandHandler<Book> {
  constructor(private readonly database: PostgresDatabase) {
    super();
  }
  protected override runKey(event: Book): string | null {
    return event.payload.approvalId ?? null;
  }
  async execute(event: Book): Promise<IResult<unknown>> {
    await this.database.run('INSERT INTO effects (approval_id) VALUES (?)', event.payload.approvalId);
    return Result.ok({ booked: true });
  }
}

describe('RecoverStalledApprovalsCommandHandler, in the database (F06, ADR 203)', () => {
  let database: PostgresDatabase;
  let approvals: PostgresApprovals;
  let uses: PostgresApprovalUses;
  const accountId = Id.generate();

  beforeEach(async () => {
    database = await PostgresDatabase.open(await createEphemeralUrl());
    approvals = new PostgresApprovals(database);
    uses = new PostgresApprovalUses(database);
    await database.migrate();
    await database.run('CREATE TABLE effects (approval_id TEXT NOT NULL)');
    announced = [];
  });
  afterEach(() => database.close());

  /** The approvals announced again, as the sweep's context relays its events once it committed. */
  let announced: string[] = [];
  class Heard extends EventHandler<ApprovalRetriedEvent> {
    async execute(event: ApprovalRetriedEvent): Promise<IResult<unknown>> {
      announced.push(event.payload.approvalId);
      return Result.ok();
    }
  }
  const context = () => {
    const bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => T0 });
    void bus.subscribe(ApprovalRetriedEvent.name, new Heard());
    return new ExecutionContext({
      traceId: 'trace',
      auth: { subjectId: accountId.value, role: 'USER' },
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });
  };
  const granted = async (expiresAt = minutes(60)) => {
    const approval = Approval.request({
      accountId,
      operation: 'BookStay',
      intentionId: 'quote-1',
      digest: 'abc123',
      expiresAt,
      at: T0,
    }).data!;
    approval.grant({ by: accountId, at: T0 });
    approval.pullDomainEvents();
    await approvals.save(approval);
    return approval._id.value;
  };
  const use = (approvalId: string) =>
    uses.use(approvalId, accountId.value, null, 'BookStay', { id: 'quote-1', arguments: {} }, 'abc123', T0);
  const book = (approvalId: string) => {
    const ctx = context();
    return new BookHandler(database).handle(ctx.eventBus.publish(Book.set({ approvalId }), ctx));
  };
  const sweep = (at: Date) => {
    const ctx = context();
    return new RecoverStalledApprovalsCommandHandler(approvals, new PostgresApprovalRuns(database), () => at).handle(
      ctx.eventBus.publish(RecoverStalledApprovalsCommandEvent.set({}), ctx),
    );
  };
  const effects = async (approvalId: string) =>
    (await database.all('SELECT 1 FROM effects WHERE approval_id = ?', approvalId)).length;
  const retriedAnnounced = async (approvalId: string) => announced.filter(id => id === approvalId).length;

  it('gives back, and announces again, an approval whose operation stopped before it committed: the operation then runs once', async () => {
    const approvalId = await granted();
    expect((await use(approvalId)).isSuccess()).toBe(true);
    // The process stops here: the operation's command never committed.

    expect((await sweep(minutes(4))).result?.data).toEqual({ executed: 0, givenBack: 0 });
    expect((await approvals.findById(approvalId))!.executing).toBe(true);

    expect((await sweep(minutes(6))).result?.data).toEqual({ executed: 0, givenBack: 1 });
    const recovered = (await approvals.findById(approvalId))!;
    expect(recovered.executing).toBe(false);
    expect(recovered.status(minutes(6))).toBe('granted');
    expect(await retriedAnnounced(approvalId)).toBe(1);

    // The owning context hears the grant again: it uses the approval and runs the operation, once.
    expect((await use(approvalId)).isSuccess()).toBe(true);
    expect((await book(approvalId)).status).toBe(OperationStatus.SUCCESS);
    expect(await effects(approvalId)).toBe(1);
  });

  it('settles executed an approval whose operation committed before the process stopped, and never runs it again', async () => {
    const approvalId = await granted();
    expect((await use(approvalId)).isSuccess()).toBe(true);
    expect((await book(approvalId)).status).toBe(OperationStatus.SUCCESS);
    // The process stops here: the approval is never settled.

    expect((await sweep(minutes(6))).result?.data).toEqual({ executed: 1, givenBack: 0 });
    const settled = (await approvals.findById(approvalId))!;
    expect(settled.status(minutes(6))).toBe('executed');
    expect(await retriedAnnounced(approvalId)).toBe(0);

    // A run asked again under the same approval changes nothing.
    expect((await book(approvalId)).status).toBe(OperationStatus.SUCCESS);
    expect(await effects(approvalId)).toBe(1);
  });

  it('never runs an operation twice when a run that committed is retried after the approval was given back', async () => {
    const approvalId = await granted();
    expect((await use(approvalId)).isSuccess()).toBe(true);
    expect((await book(approvalId)).status).toBe(OperationStatus.SUCCESS);
    await uses.giveBack(approvalId, accountId.value);

    expect((await use(approvalId)).isSuccess()).toBe(true);
    const again = await book(approvalId);

    expect(again.status).toBe(OperationStatus.SUCCESS);
    expect(again.result?.data).toBeUndefined();
    expect(await effects(approvalId)).toBe(1);
  });

  it('gives back, and announces to nobody, an approval that expired while its operation was stopped', async () => {
    const approvalId = await granted(minutes(3));
    expect((await use(approvalId)).isSuccess()).toBe(true);

    expect((await sweep(minutes(6))).result?.data).toEqual({ executed: 0, givenBack: 1 });
    const recovered = (await approvals.findById(approvalId))!;
    expect(recovered.status(minutes(6))).toBe('expired');
    expect(await retriedAnnounced(approvalId)).toBe(0);
  });

  it('takes the lease from the use: an approval used less than the lease ago is left alone', async () => {
    const approvalId = await granted();
    expect((await use(approvalId)).isSuccess()).toBe(true);

    await sweep(new Date(T0.getTime() + APPROVAL_RUN_LEASE_MS - 1));

    expect((await approvals.findById(approvalId))!.executing).toBe(true);
  });
});
