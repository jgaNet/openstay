import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';

import { MarkTesterAccountsCommandEvent } from './MarkTesterAccountsCommandEvent';
import { maskEmail } from '@Contexts/Accounts/Application/Logging/maskEmail';

/** Who marked an account that the configuration names as a test account: the configuration, not a person. */
export const MARKED_BY_CONFIGURATION = 'TESTER_EMAILS';

/**
 * Marks the accounts the configuration names (TESTER_EMAILS) as test accounts, as an administrator does, through the aggregate's own
 * `markAsTester`, which records AccountMarkedAsTester: the integration event reaches Booking through the outbox as usual. It runs at
 * startup, so an account that signs up afterwards is marked at the next start.
 *
 * It only adds the mark: an account already a test account is left as it is, and removing an email from TESTER_EMAILS does not unmark
 * its account — an administrator does, at POST /admin/accounts/{id}/unmark-as-tester. An email that is not one, that names no account,
 * or an account the aggregate refuses (closed, whose email is gone, so it names no account) is skipped with a log
 * line: none of them stops the start, and the run succeeds with what it marked and what it skipped.
 */
export class MarkTesterAccountsCommandHandler extends CommandHandler<MarkTesterAccountsCommandEvent> {
  constructor(
    private readonly accounts: IAccounts,
    private readonly clock: () => Date,
  ) {
    super();
  }

  async execute({ payload }: MarkTesterAccountsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    const marked: string[] = [];
    const skipped: { email: string; why: string }[] = [];
    const skip = (email: string, why: string) => {
      skipped.push({ email, why });
      context.logger?.warn(`TESTER_EMAILS: ${maskEmail(email)} is not marked as a test account: ${why}`, {
        traceId: context.traceId,
      });
    };

    for (const raw of payload.emails) {
      const email = Email.create(raw);
      if (email.isFailure()) {
        skip(raw, 'InvalidEmail');
        continue;
      }
      const account = await this.accounts.findByEmail(email.data);
      if (!account) {
        skip(raw, 'NoSuchAccount');
        continue;
      }
      if (account.isTester) continue;

      const tester = account.markAsTester({ by: MARKED_BY_CONFIGURATION, at });
      if (tester.isFailure()) {
        skip(raw, tester.error.type);
        continue;
      }
      const saved = await this.accounts.save(account);
      if (saved.isFailure()) return saved;
      this.publishDomainEvents(account, context);
      marked.push(account._id.value);
    }

    return Result.ok({ marked, skipped });
  }
}
