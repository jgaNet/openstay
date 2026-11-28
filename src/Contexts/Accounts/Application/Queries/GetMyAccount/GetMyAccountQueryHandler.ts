import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { MyAccountView } from '@Contexts/Accounts/Domain/Account/AccountReadModels';

/** A signed-in person reads their own account, and no one else's: its view and the language it reads its notices in (feature 86). */
export class GetMyAccountQueryHandler extends QueryHandler<IAccountQueries, void, IResult<MyAccountView>> {
  async execute(_: void, context: ExecutionContext): Promise<IResult<MyAccountView>> {
    const signedIn = requireSignedIn(context, 'Accounts');
    if (signedIn.isFailure()) return signedIn;

    const account = await this.queries.findView(signedIn.data.value);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const language = await this.queries.findLanguage(account.id);
    if (language === null) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const terms = await this.queries.findTermsAcceptance(account.id);
    return Result.ok({ ...account, language, termsAccepted: terms.accepted });
  }
}
