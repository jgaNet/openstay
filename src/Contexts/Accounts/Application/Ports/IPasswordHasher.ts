import { Password } from '@Contexts/Accounts/Domain/Account/Password';

/**
 * What turns a password into what an account keeps of it, and tells whether a password is the
 * one a hash was made of. Hashing is salted, so not a function of the business state
 * (DOMAIN-NON-DETERMINISM): it is a port, and the account receives the hash as a plain value.
 */
export interface IPasswordHasher {
  hash(password: Password): Promise<string>;
  matches(password: string, hash: string): Promise<boolean>;
}
