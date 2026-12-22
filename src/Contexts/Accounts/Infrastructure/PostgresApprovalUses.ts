import { ConcurrencyConflictException, Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';

import { Approval } from '@Contexts/Accounts/Domain/Approval/Approval';
import {
  ApprovalIntention,
  ApprovalOutcome,
  IApprovalUses,
} from '@Contexts/Accounts/Domain/Approval/Ports/IApprovalUses';

import { PostgresApprovals } from './PostgresApprovals';

/** The attempts a use gets when another writer took the approval first: the last conflict is the refusal (ADR 25). */
const CONFLICT_ATTEMPTS = 3;

/** A transaction that lost a race and runs again, read afresh. */
const RETRY = Symbol('retry');

/**
 * Uses, gives back and settles an approval, each in a transaction of Accounts' own (ADR 100, ADR 119, after ADR 47): the
 * operation's handler calls it before its own transaction begins and after it ended, since that one holds the write turn. The approval is read at its version and written at the
 * next one; a conflict is read again and decided again, and the last one is the refusal, so of two operations on one approval
 * only the first to write uses it. The event of a use or of an outcome is stored with it and published after its commit.
 */
export class PostgresApprovalUses implements IApprovalUses {
  private readonly approvals: PostgresApprovals;

  constructor(private readonly database: PostgresDatabase) {
    this.approvals = new PostgresApprovals(database);
  }

  use(
    approvalId: string,
    accountId: string,
    clientId: string | null,
    operation: string,
    intention: ApprovalIntention,
    digest: string,
    at: Date,
  ): Promise<IResult<undefined>> {
    return this.#inOwnTransaction(approvalId, approval =>
      approval.use({
        by: new Id(accountId),
        client: clientId,
        operation,
        intentionId: intention.id,
        arguments: intention.arguments,
        digest,
        at,
      }),
    );
  }

  giveBack(approvalId: string, accountId: string): Promise<IResult<undefined>> {
    return this.#inOwnTransaction(approvalId, approval => approval.giveBack({ by: new Id(accountId) }));
  }

  settle(approvalId: string, accountId: string, outcome: ApprovalOutcome, at: Date): Promise<IResult<undefined>> {
    const by = new Id(accountId);
    return this.#inOwnTransaction(approvalId, approval =>
      outcome.status === 'executed'
        ? approval.settleExecuted({ by, result: outcome.result, at })
        : approval.settleFailed({ by, error: outcome.error, at }),
    );
  }

  async #inOwnTransaction(
    approvalId: string,
    decide: (approval: Approval) => IResult<undefined>,
  ): Promise<IResult<undefined>> {
    for (let attempt = 1; ; attempt++) {
      const unitOfWork = new PostgresUnitOfWork(this.database);
      await unitOfWork.beginTransaction();
      // The statements run in the transaction, on its connection (ADR 204).
      const outcome = await unitOfWork.within(async (): Promise<IResult<undefined> | typeof RETRY> => {
        try {
          const approval = await this.approvals.findById(approvalId);
          if (!approval) {
            await unitOfWork.rollbackTransaction();
            return Result.fail(new NotFoundException('Accounts', 'No such approval', { approvalId }));
          }

          const decided = decide(approval);
          if (decided.isFailure()) {
            await unitOfWork.rollbackTransaction();
            return decided;
          }

          const saved = await this.approvals.save(approval);
          if (saved.isFailure()) {
            await unitOfWork.rollbackTransaction();
            if (saved.error instanceof ConcurrencyConflictException && attempt < CONFLICT_ATTEMPTS) return RETRY;
            return saved;
          }

          await unitOfWork.outbox.append(approval.pullDomainEvents());
          await unitOfWork.commitTransaction();
          return Result.ok();
        } catch (error) {
          if (unitOfWork.hasActiveTransaction()) await unitOfWork.rollbackTransaction();
          throw error;
        }
      });
      if (outcome === RETRY) continue;
      return outcome;
    }
  }
}
