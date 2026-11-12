/**
 * The codes of two-factor sign-in (request 77): the code of a step for a secret, as RFC 6238 makes it (HMAC-SHA-1, six digits). It is a
 * function of the secret and the step, so the domain may ask for it; the aggregate compares a given code with the codes of the steps
 * around the machine's time, and decides. The port keeps the algorithm out of the domain.
 */
export interface ITwoFactorCodes {
  codeAt(secret: string, step: number): string;
}
