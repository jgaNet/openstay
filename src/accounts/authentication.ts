import { HttpError } from '../http';
import type { Account, Accounts } from './accounts';

/** The token in an `Authorization: Bearer <token>` header, if there is one. */
function bearerToken(header: string): string | undefined {
  return /^Bearer\s+(\S+)$/i.exec(header)?.[1];
}

/**
 * The account a request is signed in as. A request with no token, or a token that proves nothing,
 * is refused with `401`; `message` says what the refusal asks the caller to do.
 */
export async function signedInAccount(
  accounts: Accounts,
  authorization: string | undefined,
  message: string,
): Promise<Account> {
  const token = authorization === undefined ? undefined : bearerToken(authorization);
  const account = token === undefined ? undefined : await accounts.findByToken(token);
  if (account === undefined) {
    throw new HttpError(401, message);
  }
  return account;
}

/**
 * The account a request is signed in as, or `undefined` when it carries no Authorization header at all.
 * A header that proves nothing is still refused with `401`: a signed-out caller says nothing.
 */
export async function currentAccount(
  accounts: Accounts,
  authorization: string | undefined,
): Promise<Account | undefined> {
  if (authorization === undefined) {
    return undefined;
  }
  return signedInAccount(accounts, authorization, 'the token does not sign you in');
}
