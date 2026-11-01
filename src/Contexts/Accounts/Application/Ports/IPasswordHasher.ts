/**
 * Hashes passwords. The salt is random, so the hash of one password differs each time: the
 * randomness is the adapter's, and the aggregate only keeps the hash it is given.
 */
export interface IPasswordHasher {
  hash(password: string): Promise<string>;
  matches(password: string, hash: string): Promise<boolean>;
}
