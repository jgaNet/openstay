import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { NotTheCurrentTerms } from '@Contexts/Accounts/Domain/Terms/TermsExceptions';
import { ITermsVersions } from '@Contexts/Accounts/Domain/Terms/Ports/ITermsVersions';

import { AcceptTermsCommandEvent } from './AcceptTermsCommandEvent';

/**
 * The signed-in account accepts the current version of the terms (request 98). A version that is not the current one, or one that
 * does not exist, is refused here; the aggregate refuses a closed account. The account is saved at the version it was read at.
 */
export class AcceptTermsCommandHandler extends CommandHandler<AcceptTermsCommandEvent> {
  constructor(
    private readonly accounts: IAccounts,
    private readonly terms: ITermsVersions,
  ) {
    super();
  }

  async execute({ payload }: AcceptTermsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const current = await this.terms.findCurrent();
    if (!current || current.versionName !== payload.version) {
      return Result.fail(new NotTheCurrentTerms(payload.version));
    }

    const account = await this.accounts.findById(by.data.value);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const accepted = account.acceptTerms({ version: payload.version });
    if (accepted.isFailure()) return accepted;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok();
  }
}
