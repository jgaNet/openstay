import { AccountLinkView } from '@Contexts/Accounts/Domain/AccountLink/AccountLinkReadModels';

/**
 * The links as read models: what the transport asks to say who a token's subject is, and what an account reads on its page.
 * Never an aggregate. It lives in the Domain, where the transport and another context's Infrastructure may read it (ADR 3).
 */
export interface IAccountLinkQueries {
  /** The account a subject of this issuer is linked to, or null when it is not (or no longer). */
  findAccountOf(issuer: string, subject: string): Promise<string | null>;
  /** The links an account holds, the most recent first; the removed ones are not among them. */
  findViewsOf(accountId: string): Promise<AccountLinkView[]>;
}
