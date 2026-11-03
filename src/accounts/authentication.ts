import type { Account, AccountStore } from './account-store';

/** The token in an `Authorization: Bearer` header, or undefined when the header is missing or not a bearer one. */
export function bearerToken(header: string | undefined): string | undefined {
  return /^bearer\s+(\S+)$/i.exec(header ?? '')?.[1];
}

/** The account the header's bearer token belongs to, or undefined when there is no such account. */
export async function accountOf(store: AccountStore, header: string | undefined): Promise<Account | undefined> {
  const token = bearerToken(header);
  return token === undefined ? undefined : store.findByToken(token);
}
