import { awaitOperation, EventHandler, ExecutionContext, IOperation, OperationStatus } from '@Architecture/Application';
import { CommandEvent, IResult, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { ApprovalGrantedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ApprovalIntegrationEvents';

import { DismissReportCommandEvent } from '@Contexts/Moderation/Application/Commands/DismissReport/DismissReportCommandEvent';
import { UpholdReportCommandEvent } from '@Contexts/Moderation/Application/Commands/UpholdReport/UpholdReportCommandEvent';
import { ConfirmAppealCommandEvent } from '@Contexts/Moderation/Application/Commands/ConfirmAppeal/ConfirmAppealCommandEvent';
import { ReverseAppealCommandEvent } from '@Contexts/Moderation/Application/Commands/ReverseAppeal/ReverseAppealCommandEvent';
import { IApprovals } from '@Contexts/Moderation/Application/Ports/IApprovals';
import { refusalOf } from '@SharedKernel/Application/Approvals';
import { ApprovalArgumentsMissing } from '@Contexts/Moderation/Domain/ModerationCase/ApprovalExceptions';

type Arguments = Record<string, unknown>;
type Build = (intentionId: string, args: Arguments, approvalId: string) => IResult<CommandEvent<unknown>>;

/** The command, built when the arguments carry what it needs, each of its type; refused by name otherwise. */
function needs(
  args: Arguments,
  wanted: Record<string, 'string' | 'number'>,
  build: () => CommandEvent<unknown>,
): IResult<CommandEvent<unknown>> {
  const missing = Object.entries(wanted)
    .filter(([name, type]) => typeof args[name] !== type || (type === 'number' && !Number.isFinite(args[name])))
    .map(([name]) => name);
  return missing.length ? Result.fail(new ApprovalArgumentsMissing(missing)) : Result.ok(build());
}

/**
 * Moderation' operations that run on an approval, by the name the approval was asked for: each builds its command on the intention's id,
 * with the arguments the approval carries beside it (ADR 119), and the approval.
 */
const COMMANDS: Record<string, Build> = {
  DismissReport: (reportId, args, approvalId) =>
    needs(args, { note: 'string' }, () =>
      DismissReportCommandEvent.set({ reportId, note: String(args.note), approvalId }),
    ),
  UpholdReport: (reportId, args, approvalId) =>
    needs(args, { note: 'string' }, () =>
      UpholdReportCommandEvent.set({ reportId, note: String(args.note), approvalId }),
    ),
  ConfirmAppeal: (reportId, args, approvalId) =>
    needs(args, { note: 'string' }, () =>
      ConfirmAppealCommandEvent.set({ reportId, note: String(args.note), approvalId }),
    ),
  ReverseAppeal: (reportId, args, approvalId) =>
    needs(args, { note: 'string' }, () =>
      ReverseAppealCommandEvent.set({ reportId, note: String(args.note), approvalId }),
    ),
};

/**
 * The refusals that say where the approval stands rather than what the operation decided: one used already (by an earlier delivery
 * of the same grant, or by the assistant's call), not granted, refused, expired or not found. The approval is not this delivery's to
 * settle.
 */
const STANDING = new Set([
  'ApprovalAlreadyUsed',
  'ApprovalNotGranted',
  'ApprovalRefused',
  'ApprovalExpired',
  'ApprovalNotFound',
]);

/** How long the reaction waits for the operation it runs: a payment asks the provider. */
const OUTCOME_TIMEOUT_MS = 120_000;

/**
 * The anti-corruption reaction to Accounts' word that an approval was granted (ADR 119): when the operation is Moderation' own (an administrator's decision on a report, dismissing or upholding it (ADR 117)),
 * Moderation runs its command on the intention, with the arguments the approval carries and the approval, as the account that granted it
 * and the client that asked for it, as the transport would; the command uses the approval as it does when the assistant calls, so
 * the operation runs once, whoever calls first, and settles it with its outcome. Any other operation is another context's.
 *
 * The command runs before the reaction's own transaction, and the approval is settled after it: that transaction would hold the
 * write turn the command and Accounts each need (ADR 47). An approval that does not carry what the command needs, or whose intention
 * changed since (ApprovalMismatch), is settled failed here, as the command never ran on it. A failure that is no rule's leaves the
 * approval granted, and the reaction fails, so that the grant is delivered again (EVENT-AFTER-COMMIT).
 */
export class ApprovalGrantedIntegrationEventHandler extends EventHandler<ApprovalGrantedIntegrationEvent> {
  constructor(
    private readonly approvals: IApprovals,
    private readonly clock: Clock,
  ) {
    super();
  }

  override async handle(
    operation: IOperation<ApprovalGrantedIntegrationEvent>,
  ): Promise<IOperation<ApprovalGrantedIntegrationEvent>> {
    const ran = await this.run(operation.event, operation.context);
    if (ran.isFailure()) {
      operation.context.logger?.warn(`${this.constructor.name} will run again: ${String(ran.error)}`, {
        traceId: operation.context.traceId,
      });
      return operation.failed(ran.error);
    }
    return super.handle(operation);
  }

  /** The delivery, recorded in the reaction's own transaction once the operation ran: nothing else is saved here. */
  async execute(): Promise<IResult<unknown>> {
    return Result.ok();
  }

  private async run(event: ApprovalGrantedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { approvalId, accountId, clientId, operation, intentionId } = event.payload;
    const build = COMMANDS[operation];
    if (!build) return Result.ok();

    const command = build(intentionId, event.payload.arguments ?? {}, approvalId);
    if (command.isFailure()) {
      const refusal = refusalOf(command.error)!;
      await this.approvals.settle(approvalId, accountId, { status: 'failed', error: refusal }, this.clock());
      return Result.ok();
    }

    const asAccount = new ExecutionContext({
      traceId: context.traceId,
      auth: { subjectId: accountId, role: Role.USER, ...(clientId ? { clientId } : {}) },
      eventBus: context.eventBus,
      unitOfWork: context.unitOfWork?.another(),
      logger: context.logger,
    });
    const done = await awaitOperation(context.eventBus.publish(command.data, asAccount), {
      timeoutMs: OUTCOME_TIMEOUT_MS,
    });
    if (done.status === OperationStatus.SUCCESS) {
      const result = done.result?.isSuccess() ? (done.result.data ?? null) : null;
      await this.approvals.settle(approvalId, accountId, { status: 'executed', result }, this.clock());
      return Result.ok();
    }
    if (done.status !== OperationStatus.ERROR || !done.result?.isFailure()) return Result.ok();

    const refusal = refusalOf(done.result.error);
    if (!refusal) return Result.fail(done.result.error);
    if (STANDING.has(refusal.name)) return Result.ok();
    await this.approvals.settle(approvalId, accountId, { status: 'failed', error: refusal }, this.clock());
    return Result.ok();
  }
}
