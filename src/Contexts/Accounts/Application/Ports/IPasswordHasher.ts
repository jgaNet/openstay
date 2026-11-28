/**
 * Turns a password into what is stored, and checks one against it. The salt is random, which is why
 * this is a port and not the aggregate's business: the aggregate receives the hash as a plain value.
 */
export interface IPasswordHasher {
  hash(password: string): Promise<string>;
  /** `hash` is null when no account has the email: the check still takes as long, and answers false. */
  verify(password: string, hash: string | null): Promise<boolean>;
}
