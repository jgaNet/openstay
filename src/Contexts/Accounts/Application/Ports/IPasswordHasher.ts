/**
 * Turns a password into what an account stores, and checks one against it. The salt is randomness, so
 * the hash is a port: the aggregate receives its result as a plain value.
 */
export interface IPasswordHasher {
  hash(password: string): string;
  verify(password: string, hash: string): boolean;
}
