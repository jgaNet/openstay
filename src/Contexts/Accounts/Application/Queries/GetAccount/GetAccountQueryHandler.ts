import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { AdministeredAccountView } from '@Contexts/Accounts/Domain/Account/AccountReadModels';

/** An administrator reads any account, its status and, unless it is closed, its email (request 66). Anyone else is refused. */
export class GetAccountQueryHandler extends QueryHandler<
  IAccountQueries,
  { id: string },
  IResult<AdministeredAccountView>
> {
  async execute({ id }: { id: string }, context: ExecutionContext): Promise<IResult<AdministeredAccountView>> {
    const caller = requireSignedIn(context, 'Accounts');
    if (caller.isFailure()) return caller;
    if (!(await this.queries.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Accounts', 'Only an administrator reads an account'));
    }

    const account = await this.queries.findAdministeredView(id);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    return Result.ok(account);
  }
}
