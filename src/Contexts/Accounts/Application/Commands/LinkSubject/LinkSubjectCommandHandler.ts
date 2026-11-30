import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { AccountLink, LinkableAccount } from '@Contexts/Accounts/Domain/AccountLink/AccountLink';
import { UnknownSubject } from '@Contexts/Accounts/Domain/AccountLink/AccountLinkExceptions';
import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IAccountLinks } from '@Contexts/Accounts/Application/Ports/IAccountLinks';
import { IDelegatedTokens } from '@Contexts/Accounts/Application/Ports/IDelegatedTokens';

import { LinkSubjectCommandEvent } from './LinkSubjectCommandEvent';

/** What linking answers: the link, and the account the subject now calls as. */
export interface LinkedSubject {
  id: string;
  accountId: string;
}

/**
 * Links the subject a token names to the account its email names (ADR 103). Anyone may ask: the token is the proof, and
 * there is nobody signed in yet. A token that proves nothing is an unknown subject; a subject linked already is answered its
 * standing link, and nothing is recorded twice. The rule is the aggregate's: both sides must have verified the email, and a
 * closed account, with no email, is never found. The result is `{ id, accountId }`.
 */
export class LinkSubjectCommandHandler extends CommandHandler<LinkSubjectCommandEvent> {
  /** Anyone may link: the token carries its own proof (API-CALLER-AT-TRANSPORT). */
  static readonly anonymous = true;

  constructor(
    private readonly tokens: IDelegatedTokens,
    private readonly links: IAccountLinks,
    private readonly accounts: IAccounts,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: LinkSubjectCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const claims = await this.tokens.verify(payload.token);
    if (!claims) return Result.fail(new UnknownSubject());

    const standing = await this.links.findStanding(claims.issuer, claims.subject);
    if (standing) return Result.ok<LinkedSubject>({ id: standing._id.value, accountId: standing.accountId.value });

    const account = await this.accountNamedBy(claims.email);
    const linked = AccountLink.link({ claims, account, at: this.clock() });
    if (linked.isFailure()) return linked;

    const saved = await this.links.save(linked.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(linked.data, context);
    return Result.ok<LinkedSubject>({ id: linked.data._id.value, accountId: linked.data.accountId.value });
  }

  /** The account the email names, as the link needs to know it; null when the email is none, malformed or nobody's. */
  private async accountNamedBy(raw: string | null): Promise<LinkableAccount | null> {
    if (!raw) return null;
    const email = Email.create(raw);
    if (email.isFailure()) return null;
    const account = await this.accounts.findByEmail(email.data);
    return account ? { id: account._id, emailVerified: account.emailVerified } : null;
  }
}
