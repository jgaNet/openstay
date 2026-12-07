import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { Email, Role } from '@SharedKernel/Domain';

import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { AccountFoundByEmailView } from '@Contexts/Accounts/Domain/Account/AccountReadModels';

/**
 * An administrator finds an account by its email, to act as it (ADR 125): its id, roles, whether two-factor authentication is on
 * and whether it is suspended. An email nobody has, or one that is not an email, is not found; anyone who is not an administrator
 * is refused (NotAllowed). The caller is the subject: an administrator acting as an account is that account here.
 */
export class FindAccountByEmailQueryHandler extends QueryHandler<
  IAccountQueries,
  { email: string },
  IResult<AccountFoundByEmailView>
> {
  protected async guard(_: { email: string }, context: ExecutionContext): Promise<IResult<unknown>> {
    const { subjectId, role } = context.auth;
    if (!subjectId) return Result.fail(new NotAllowedException('Accounts', 'Authentication required'));
    if (role === Role.ADMIN || (await this.queries.isAdministrator(subjectId))) return Result.ok();
    return Result.fail(new NotAllowedException('Accounts', 'Only an administrator finds an account by its email'));
  }

  async execute({ email }: { email: string }): Promise<IResult<AccountFoundByEmailView>> {
    const address = Email.create(email);
    const account = address.isSuccess() ? await this.queries.findAccountByEmail(address.data) : null;
    if (!account) return Result.fail(new NotFoundException('Accounts', 'No account has this email'));
    return Result.ok(account);
  }
}
