/**
 * The source of the secrets two-factor sign-in is made from (request 77): randomness, which the domain does not make. `secret()` proposes
 * 32 base32 characters; `recoveryCodes()` proposes ten codes of ten base32 characters, all different. The Account aggregate checks their
 * shape and keeps them (the source proposes, the domain disposes).
 */
export interface ITwoFactorSecrets {
  secret(): string;
  recoveryCodes(): string[];
}
