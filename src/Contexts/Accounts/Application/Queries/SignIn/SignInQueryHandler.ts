import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { IAccountQueries } from '@Contexts/Accounts/Application/Ports/IAccountQueries';
import { IPasswordHasher } from '@Contexts/Accounts/Application/Ports/IPasswordHasher';
import { ISessionTokens } from '@Contexts/Accounts/Application/Ports/ISessionTokens';

export interface SignInInput {
  email: string;
  password: string;
}

/**
 * Checks an email and a password and answers a token. Signing in is not a fact of the domain: nothing
 * changes and nothing is recorded. An unknown email and a wrong password are refused the same way, so
 * that nobody learns which emails have accounts.
 */
export class SignInQueryHandler extends QueryHandler<IAccountQueries, SignInInput, IResult<{ token: string }>> {
  constructor(
    queries: IAccountQueries,
    private hasher: IPasswordHasher,
    private tokens: ISessionTokens,
  ) {
    super(queries);
  }

  async execute({ email, password }: SignInInput, _: ExecutionContext): Promise<IResult<{ token: string }>> {
    const refused = Result.fail(new NotAllowedException('Accounts', 'Invalid email or password'));

    const parsed = Email.create(email);
    if (parsed.isFailure()) return refused;

    const credentials = await this.queries.findCredentialsByEmail(parsed.data.value);
    if (!credentials || !this.hasher.verify(password, credentials.passwordHash)) return refused;

    return Result.ok({ token: await this.tokens.issue(credentials.id) });
  }
}
