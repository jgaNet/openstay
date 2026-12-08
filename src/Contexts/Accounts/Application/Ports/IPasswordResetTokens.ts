/**
 * The source of the tokens a password reset link carries (ADR 128): randomness, which the domain does not make. It proposes 32
 * random bytes in base64url; the Account aggregate checks their shape and keeps the token (the source proposes, the domain
 * disposes).
 */
export interface IPasswordResetTokens {
  propose(): string;
}
