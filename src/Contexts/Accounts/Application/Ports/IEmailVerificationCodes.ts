/**
 * The source of the codes an account verifies its email with (request 76): randomness, which the domain does not make. It
 * proposes six digits, as a string; the Account aggregate checks their shape and keeps the code (the source proposes, the domain
 * disposes).
 */
export interface IEmailVerificationCodes {
  propose(): string;
}
