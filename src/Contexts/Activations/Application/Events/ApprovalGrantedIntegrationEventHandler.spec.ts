import { EventEmitter } from 'events';

import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { CommandEvent, Exception, IResult, Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { ApprovalGrantedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ApprovalIntegrationEvents';

import { ReserveFeatureCommandEvent } from '@Contexts/Activations/Application/Commands/ReserveFeature/ReserveFeatureCommandEvent';
import { AddFeatureBeneficiaryCommandEvent } from '@Contexts/Activations/Application/Commands/AddFeatureBeneficiary/AddFeatureBeneficiaryCommandEvent';
import { RemoveFeatureBeneficiaryCommandEvent } from '@Contexts/Activations/Application/Commands/RemoveFeatureBeneficiary/RemoveFeatureBeneficiaryCommandEvent';
import { ExtendFeatureReservationCommandEvent } from '@Contexts/Activations/Application/Commands/ExtendFeatureReservation/ExtendFeatureReservationCommandEvent';
import { OpenFeatureCommandEvent } from '@Contexts/Activations/Application/Commands/OpenFeature/OpenFeatureCommandEvent';
import { ApprovalOutcome, IApprovals } from '@Contexts/Activations/Application/Ports/IApprovals';
import {
  ApprovalAlreadyUsed,
  ApprovalMismatch,
} from '@Contexts/Activations/Domain/FeatureActivation/ApprovalExceptions';

import { ApprovalGrantedIntegrationEventHandler } from './ApprovalGrantedIntegrationEventHandler';

/**
 * Activations' reaction to an approval granted (ADR 119): for an operation of its own it builds the command from the intention and the
 * arguments the approval carries, runs it as the account and the client that asked, and settles the approval with its outcome; an
 * approval used already (the same grant delivered twice) runs nothing again; one that lacks an argument the command needs, or
 * whose intention changed, is failed by name; a failure that is no rule's fails the reaction, so that the grant is delivered
 * again, and settles nothing. Another context's operation is not Activations' business.
 */
const AT = new Date('2026-12-06T10:00:00.000Z');

class Refused extends Exception {
  constructor() {
    super({ service: 'Activations', type: 'FeatureAlreadyOpen', message: 'A rule refused it' });
  }
}

/** The approvals as Activations' port sees them: every settlement said, in order. */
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

const ORG = { kind: 'organisation', id: 'org-1' };
const UNTIL = '2027-06-01T00:00:00.000Z';

describe('Activations: ApprovalGrantedIntegrationEventHandler', () => {
  it.each([
    [
      ReserveFeatureCommandEvent,
      'ReserveFeature',
      { beneficiaries: [ORG], until: UNTIL },
      { feature: 'group-quotes', beneficiaries: [ORG], until: UNTIL },
    ],
    [
      AddFeatureBeneficiaryCommandEvent,
      'AddFeatureBeneficiary',
      { beneficiary: ORG },
      { feature: 'group-quotes', beneficiary: ORG },
    ],
    [
      RemoveFeatureBeneficiaryCommandEvent,
      'RemoveFeatureBeneficiary',
      { beneficiary: 'organisation:org-1' },
      { feature: 'group-quotes', beneficiary: 'organisation:org-1' },
    ],
    [
      ExtendFeatureReservationCommandEvent,
      'ExtendFeatureReservation',
      { until: UNTIL },
      { feature: 'group-quotes', until: UNTIL },
    ],
    [OpenFeatureCommandEvent, 'OpenFeature', {}, { feature: 'group-quotes' }],
  ] as const)(
    'builds %p on the feature, from the arguments the approval carries',
    async (command, operation, args, payload) => {
      const { handler, deliver } = await wired([command.name]);
      expect((await deliver(granted(operation, 'group-quotes', args))).succeeded).toBe(true);
      expect(handler.asked).toEqual([
        {
          name: command.name,
          payload: { ...payload, approvalId: 'approval-1' },
          auth: { subjectId: 'account-1', role: 'USER', clientId: 'assistant-1', clientName: undefined },
        },
      ]);
    },
  );

  it('settles the approval executed with the answer; delivered twice, it runs once', async () => {
    const { approvals, handler, deliver } = await wired(
      [OpenFeatureCommandEvent.name],
      [() => Result.ok({ feature: 'group-quotes', state: 'open' }), () => Result.fail(new ApprovalAlreadyUsed())],
    );
    expect((await deliver(granted('OpenFeature', 'group-quotes'))).succeeded).toBe(true);
    expect((await deliver(granted('OpenFeature', 'group-quotes'))).succeeded).toBe(true);
    expect(handler.asked).toHaveLength(2);
    expect(approvals.settled).toEqual([
      { approvalId: 'approval-1', outcome: { status: 'executed', result: { feature: 'group-quotes', state: 'open' } } },
    ]);
  });

  it('settles a rule’s refusal failed, with its name and status', async () => {
    const { approvals, deliver } = await wired(
      [OpenFeatureCommandEvent.name],
      [() => Result.fail(new ApprovalMismatch()), () => Result.fail(new Refused())],
    );
    await deliver(granted('OpenFeature', 'group-quotes'));
    await deliver(granted('OpenFeature', 'group-quotes'));
    expect(approvals.settled.map(each => each.outcome)).toEqual([
      { status: 'failed', error: { name: 'ApprovalMismatch', status: 422 } },
      { status: 'failed', error: { name: 'FeatureAlreadyOpen', status: 422 } },
    ]);
  });

  it.each([
    ['ReserveFeature', { until: UNTIL }],
    ['ReserveFeature', { beneficiaries: ORG, until: UNTIL }],
    ['AddFeatureBeneficiary', { beneficiary: 'organisation:org-1' }],
    ['RemoveFeatureBeneficiary', {}],
    ['ExtendFeatureReservation', { until: 5 }],
  ] as const)(
    'fails %p by ApprovalArgumentsMissing when the approval lacks what it needs, and runs nothing',
    async (operation, args) => {
      const { approvals, handler, deliver } = await wired([]);
      expect((await deliver(granted(operation, 'group-quotes', args))).succeeded).toBe(true);
      expect(handler.asked).toEqual([]);
      expect(approvals.settled).toEqual([
        {
          approvalId: 'approval-1',
          outcome: { status: 'failed', error: { name: 'ApprovalArgumentsMissing', status: 422 } },
        },
      ]);
    },
  );

  it('fails the reaction on a failure that is no rule’s, settling nothing, so that the grant is delivered again', async () => {
    const { approvals, deliver } = await wired(
      [OpenFeatureCommandEvent.name],
      [
        () => {
          throw new Error('the database went away');
        },
      ],
    );
    expect((await deliver(granted('OpenFeature', 'group-quotes'))).succeeded).toBe(false);
    expect(approvals.settled).toEqual([]);
  });

  it('leaves another context’s operation alone', async () => {
    const { approvals, handler, deliver } = await wired([OpenFeatureCommandEvent.name]);
    expect((await deliver(granted('DismissReport', 'report-1', { note: 'Fine' }, null))).succeeded).toBe(true);
    expect(handler.asked).toEqual([]);
    expect(approvals.settled).toEqual([]);
  });
});
