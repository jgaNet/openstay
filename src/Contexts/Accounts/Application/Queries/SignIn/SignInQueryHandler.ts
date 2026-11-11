import { QueryHandler } from '@Architecture/Application';
import { Exception, IResult, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IPasswordHasher } from '@Contexts/Accounts/Application/Ports/IPasswordHasher';
import { ITokens } from '@Contexts/Accounts/Application/Ports/ITokens';

/** The one answer to a refused sign-in, the same whether the email is unknown, the password wrong, or the account suspended (request 66). */
export class SignInRefused extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'SignInRefused', message: 'The email or the password is wrong' });
  }
}

/**
 * Checks the credentials and answers a token. Nothing changes and nothing is recorded: signing in
 * is not a fact of the domain. An email no account has is checked against no hash, but the check
 * still runs, so that the answer takes as long as a wrong password does. A suspended account is refused
 * as a wrong password is (request 66).
 */
export class SignInQueryHandler extends QueryHandler<
  IAccountQueries,
  { email: string; password: string },
  IResult<{ token: string }>
> {
  constructor(
    queries: IAccountQueries,
    private readonly hasher: IPasswordHasher,
    private readonly tokens: ITokens,
  ) {
    super(queries);
  }

  async execute({ email, password }: { email: string; password: string }): Promise<IResult<{ token: string }>> {
    const parsed = Email.create(email);
    const credentials = parsed.isSuccess() ? await this.queries.findCredentials(parsed.data) : null;
    const matches = await this.hasher.verify(password, credentials?.passwordHash ?? null);

    if (!credentials || credentials.suspended || !matches) return Result.fail(new SignInRefused());
    return Result.ok({ token: await this.tokens.issue(credentials.id, credentials.sessionEpoch) });
  }
}
