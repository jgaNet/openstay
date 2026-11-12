import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';

import { ClearTraderInformationCommandEvent } from './ClearTraderInformationCommandEvent';

/** The signed-in host clears its trader information (request 78): it is a private host again, and the aggregate says so. */
export class ClearTraderInformationCommandHandler extends CommandHandler<ClearTraderInformationCommandEvent> {
  constructor(private readonly accounts: IAccounts) {
    super();
  }

  async execute(_: ClearTraderInformationCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const account = await this.accounts.findById(by.data.value);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const cleared = account.clearTraderInformation();
    if (cleared.isFailure()) return cleared;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok();
  }
}
