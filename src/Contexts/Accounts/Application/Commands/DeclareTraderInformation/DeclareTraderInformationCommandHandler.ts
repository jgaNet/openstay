import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { TraderInformation } from '@Contexts/Accounts/Domain/Account/TraderInformation';

import { DeclareTraderInformationCommandEvent } from './DeclareTraderInformationCommandEvent';

/**
 * The signed-in host declares its trader information (request 78): the value object refuses a text of the wrong length, and the
 * aggregate refuses an account that is not a host. Giving it again replaces what was declared before.
 */
export class DeclareTraderInformationCommandHandler extends CommandHandler<DeclareTraderInformationCommandEvent> {
  constructor(private readonly accounts: IAccounts) {
    super();
  }

  async execute(
    { payload }: DeclareTraderInformationCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const account = await this.accounts.findById(by.data.value);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const trader = TraderInformation.create(payload);
    if (trader.isFailure()) return trader;

    const declared = account.declareTraderInformation({ trader: trader.data });
    if (declared.isFailure()) return declared;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok();
  }
}
