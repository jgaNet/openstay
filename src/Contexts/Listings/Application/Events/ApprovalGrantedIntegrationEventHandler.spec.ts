import { EventEmitter } from 'events';

import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { CommandEvent, Exception, IResult, Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { ApprovalGrantedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ApprovalIntegrationEvents';

import { ArchiveListingCommandEvent } from '@Contexts/Listings/Application/Commands/ArchiveListing/ArchiveListingCommandEvent';
import { PublishListingCommandEvent } from '@Contexts/Listings/Application/Commands/PublishListing/PublishListingCommandEvent';
import { RefuseListingVerificationCommandEvent } from '@Contexts/Listings/Application/Commands/RefuseListingVerification/RefuseListingVerificationCommandEvent';
import { ReinstateListingCommandEvent } from '@Contexts/Listings/Application/Commands/ReinstateListing/ReinstateListingCommandEvent';
import { VerifyListingCommandEvent } from '@Contexts/Listings/Application/Commands/VerifyListing/VerifyListingCommandEvent';
import { ApprovalOutcome, IApprovals } from '@Contexts/Listings/Application/Ports/IApprovals';
import { ApprovalAlreadyUsed, ApprovalMismatch } from '@Contexts/Listings/Domain/Listing/ApprovalExceptions';

import { ApprovalGrantedIntegrationEventHandler } from './ApprovalGrantedIntegrationEventHandler';

/**
 * Listings' reaction to an approval granted (ADR 119): for an operation of its own it builds the command from the intention and the
 * arguments the approval carries, runs it as the account and the client that asked, and settles the approval with its outcome; an
 * approval used already (the same grant delivered twice) runs nothing again; one that lacks an argument the command needs, or
 * whose intention changed, is failed by name; a failure that is no rule's fails the reaction, so that the grant is delivered
 * again, and settles nothing. Another context's operation is not Listings' business.
 */
const AT = new Date('2026-12-06T10:00:00.000Z');

class Refused extends Exception {
  constructor() {
    super({ service: 'Listings', type: 'SomeRuleOfListings', message: 'A rule refused it' });
  }
}

/** The approvals as Listings' port sees them: every settlement said, in order. */
function approvalsSaid(): IApprovals & { settled: { approvalId: string; outcome: ApprovalOutcome }[] } {
  const settled: { approvalId: string; outcome: ApprovalOutcome }[] = [];
  return {
    settled,
    use: async () => Result.ok(),
    giveBack: async () => Result.ok(),
    async settle(approvalId, _accountId, outcome) {
      settled.push({ approvalId, outcome });
      return Result.ok();
    },
  };
}

/** A command's one handler, which answers as it is told and keeps what it was asked, as whom. */
class Answering extends CommandHandler<CommandEvent<unknown>> {
  readonly asked: { name: string; payload: unknown; auth: ExecutionContext['auth'] }[] = [];
  constructor(private readonly answers: Array<() => IResult<unknown>>) {
    super();
  }
  async execute(event: CommandEvent<unknown>, context: ExecutionContext): Promise<IResult<unknown>> {
    this.asked.push({ name: event.name, payload: event.payload, auth: context.auth });
    const answer = this.answers.shift() ?? (() => Result.ok());
    return answer();
  }
}

async function wired(commands: string[], answers: Array<() => IResult<unknown>> = []) {
  const bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
  const approvals = approvalsSaid();
  const handler = new Answering(answers);
  for (const name of commands) await bus.subscribe(name, handler);
  await bus.subscribe(
    ApprovalGrantedIntegrationEvent.name,
    new ApprovalGrantedIntegrationEventHandler(approvals, () => AT),
  );
  const context = new ExecutionContext({ traceId: 'trace', auth: {}, eventBus: bus });
  const deliver = async (event: ApprovalGrantedIntegrationEvent) => {
    const operation = bus.publish(event, context);
    return { succeeded: await operation.settled, operation };
  };
  return { approvals, handler, deliver };
}

const granted = (
  operation: string,
  intentionId: string,
  args: Record<string, unknown> = {},
  clientId: string | null = 'assistant-1',
) =>
  ApprovalGrantedIntegrationEvent.set({
    approvalId: 'approval-1',
    accountId: 'account-1',
    clientId,
    operation,
    intentionId,
    arguments: args,
  });

describe('Listings: ApprovalGrantedIntegrationEventHandler', () => {
  it.each([
    [PublishListingCommandEvent, 'PublishListing', 'listing-1', {}, { listingId: 'listing-1' }],
    [ArchiveListingCommandEvent, 'ArchiveListing', 'listing-1', {}, { listingId: 'listing-1' }],
    [
      VerifyListingCommandEvent,
      'VerifyListing',
      'listing-1',
      { note: 'Checked' },
      { listingId: 'listing-1', note: 'Checked' },
    ],
    [
      RefuseListingVerificationCommandEvent,
      'RefuseListingVerification',
      'listing-1',
      { reason: 'Illegible' },
      { listingId: 'listing-1', reason: 'Illegible' },
    ],
    [
      ReinstateListingCommandEvent,
      'ReinstateListing',
      'listing-1',
      { note: 'Proved' },
      { listingId: 'listing-1', note: 'Proved' },
    ],
  ] as const)(
    'builds %p from the intention and the arguments the approval carries',
    async (command, operation, intentionId, args, payload) => {
      const { handler, deliver } = await wired([command.name]);
      expect((await deliver(granted(operation, intentionId, args))).succeeded).toBe(true);
      expect(handler.asked).toEqual([
        {
          name: command.name,
          payload: { ...payload, approvalId: 'approval-1' },
          auth: { subjectId: 'account-1', role: 'USER', clientId: 'assistant-1', clientName: undefined },
        },
      ]);
    },
  );

  it('runs its command as the account and the client that asked, and settles the approval executed with the answer; delivered twice, it runs once', async () => {
    const { approvals, handler, deliver } = await wired(
      [ArchiveListingCommandEvent.name],
      [() => Result.ok({ id: 'thing-1' }), () => Result.fail(new ApprovalAlreadyUsed())],
    );
    expect((await deliver(granted('ArchiveListing', 'listing-1', {}))).succeeded).toBe(true);
    expect(approvals.settled).toEqual([
      { approvalId: 'approval-1', outcome: { status: 'executed', result: { id: 'thing-1' } } },
    ]);

    // The same grant again (a redelivery, a retry of an approval the assistant ran meanwhile): the approval is spent, the command
    // refuses it, and nothing is settled again.
    expect((await deliver(granted('ArchiveListing', 'listing-1', {}))).succeeded).toBe(true);
    expect(handler.asked).toHaveLength(2);
    expect(approvals.settled).toHaveLength(1);
  });

  it('settles a rule’s refusal failed, with its name and status: a mismatch, a rule of the operation, an argument missing', async () => {
    const { approvals, handler, deliver } = await wired(
      [ArchiveListingCommandEvent.name],
      [() => Result.fail(new ApprovalMismatch()), () => Result.fail(new Refused())],
    );
    await deliver(granted('ArchiveListing', 'listing-1', {}));
    await deliver(granted('ArchiveListing', 'listing-1', {}));
    expect(approvals.settled.map(each => each.outcome)).toEqual([
      { status: 'failed', error: { name: 'ApprovalMismatch', status: 422 } },
      { status: 'failed', error: { name: 'SomeRuleOfListings', status: 422 } },
    ]);
    expect(handler.asked).toHaveLength(2);
  });

  it.each([
    ['VerifyListing', {}, ['note']],
    ['RefuseListingVerification', { reason: 3 }, ['reason']],
    ['ReinstateListing', {}, ['note']],
  ] as const)(
    'fails %p by ApprovalArgumentsMissing when the approval lacks what it needs, and runs nothing',
    async (operation, args, missing) => {
      const { approvals, handler, deliver } = await wired([]);
      expect((await deliver(granted(operation, 'thing-1', args))).succeeded).toBe(true);
      expect(handler.asked).toEqual([]);
      expect(approvals.settled).toEqual([
        {
          approvalId: 'approval-1',
          outcome: { status: 'failed', error: { name: 'ApprovalArgumentsMissing', status: 422 } },
        },
      ]);
      expect(missing.length).toBeGreaterThan(0);
    },
  );

  it('fails the reaction on a failure that is no rule’s, settling nothing, so that the grant is delivered again', async () => {
    const { approvals, deliver } = await wired(
      [ArchiveListingCommandEvent.name],
      [
        () => {
          throw new Error('the database went away');
        },
      ],
    );
    expect((await deliver(granted('ArchiveListing', 'listing-1', {}))).succeeded).toBe(false);
    expect(approvals.settled).toEqual([]);
  });

  it('leaves another context’s operation alone', async () => {
    const { approvals, handler, deliver } = await wired([ArchiveListingCommandEvent.name]);
    expect((await deliver(granted('BookStay', 'thing-1', {}, null))).succeeded).toBe(true);
    expect(handler.asked).toEqual([]);
    expect(approvals.settled).toEqual([]);
  });
});
