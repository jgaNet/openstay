import { createHmac } from 'node:crypto';

import { DomainEvent } from '@Architecture/Domain';

/** The length of a step of a time-based code, in seconds, counted from the Unix epoch (RFC 6238, section 4). */
export const TWO_FACTOR_STEP_SECONDS = 30;

/** A secret is 160 bits, in base32 (RFC 4648) with no padding: 32 characters. The port proposes it; the aggregate checks its shape. */
export const TWO_FACTOR_SECRET_FORMAT = /^[A-Z2-7]{32}$/;

/** A code is six digits, sent as a string (RFC 6238, section 4). */
export const TWO_FACTOR_CODE_FORMAT = /^\d{6}$/;

/** A recovery code is ten characters of base32. */
export const RECOVERY_CODE_FORMAT = /^[A-Z2-7]{10}$/;

/** The recovery codes that confirming the secret answers: ten, all different (request 77). */
export const RECOVERY_CODE_COUNT = 10;

/** Why a code is given: to sign in, to confirm the secret, or to turn two-factor sign-in off. */
export type TwoFactorPurpose = 'sign-in' | 'confirm' | 'disable';

/**
 * The code of a step for a secret. Its source computes it (an HMAC, RFC 6238), a function of the secret and the step; the aggregate
 * only compares what it is given with the codes of the steps around the time, and decides.
 */
export type TwoFactorCodeAt = (secret: string, step: number) => string;

/** What the account keeps when two-factor sign-in is on (request 77). */
export interface TwoFactorSnapshot {
  /** The secret the codes are made from. */
  secret: string;
  /** The last step a code of this secret was used at: that step and every earlier one are refused. Null before any was used. */
  lastStep: number | null;
  /**
   * The recovery codes not yet spent, each kept as its hash (`recoveryCodeHash`): each works once, in place of a code. The codes
   * themselves are answered once, when two-factor sign-in is turned on, and kept nowhere.
   */
  recoveryCodes: string[];
}

/** The step a time falls in: whole steps counted from the Unix epoch. The time is the machine's, passed in. */
export function stepAt(at: Date): number {
  return Math.floor(at.getTime() / 1000 / TWO_FACTOR_STEP_SECONDS);
}

/**
 * The step a code is the code of: the current step, or the one before or after it (request 77), and a step later than `lastStep`.
 * Of the steps that match, the latest is the answer, so a code of an earlier step is never the one that counts. Null when none does.
 * The current step is the machine's, passed in: codes follow the machine's clock, not Port Ouvert's.
 */
export function stepOfCode({
  code,
  secret,
  currentStep,
  lastStep,
  codeAt,
}: {
  code: string;
  secret: string;
  currentStep: number;
  lastStep: number | null;
  codeAt: TwoFactorCodeAt;
}): number | null {
  let matched: number | null = null;
  for (const step of [currentStep - 1, currentStep, currentStep + 1]) {
    if (lastStep !== null && step <= lastStep) continue;
    if (codeAt(secret, step) === code && (matched === null || step > matched)) matched = step;
  }
  return matched;
}

/** Ten recovery codes, each of the right shape and all different: what confirming answers. */
export function areRecoveryCodes(codes: string[]): boolean {
  return (
    codes.length === RECOVERY_CODE_COUNT &&
    codes.every(code => RECOVERY_CODE_FORMAT.test(code)) &&
    new Set(codes).size === codes.length
  );
}

/** A recovery code as kept: the hex of an HMAC-SHA256. */
export const RECOVERY_CODE_HASH_FORMAT = /^[0-9a-f]{64}$/;

/**
 * What is kept of a recovery code: its HMAC-SHA256 keyed by the account's secret, so a copy of the stored hashes does not give
 * the codes, and two accounts with the same code keep different hashes. A function of its inputs: the same code always gives
 * the same hash, which is how a code given at sign-in is recognised.
 */
export function recoveryCodeHash(secret: string, code: string): string {
  return createHmac('sha256', secret).update(code).digest('hex');
}

/** Recovery codes as kept: hashes, all different, and no more than the ten (fewer once some are spent). */
export function isStoredRecoveryCodes(codes: string[]): boolean {
  return (
    codes.length <= RECOVERY_CODE_COUNT &&
    codes.every(code => RECOVERY_CODE_HASH_FORMAT.test(code)) &&
    new Set(codes).size === codes.length
  );
}

/** An account asked for a secret to turn two-factor sign-in on (request 77). The secret is not on yet. */
export class TwoFactorSecretIssuedEvent extends DomainEvent<{ accountId: string; at: string }> {}

/** An account confirmed its secret with a code, and two-factor sign-in is on (request 77). */
export class TwoFactorEnabledEvent extends DomainEvent<{ accountId: string; at: string }> {}

/** An account turned two-factor sign-in off; its recovery codes are spent (request 77). */
export class TwoFactorDisabledEvent extends DomainEvent<{ accountId: string; at: string }> {}

/** A code of the account was accepted once, for the purpose it was given for; it is refused from then on (request 77). */
export class TwoFactorCodeUsedEvent extends DomainEvent<{
  accountId: string;
  purpose: TwoFactorPurpose;
  at: string;
}> {}
