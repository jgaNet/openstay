import { IResult, Result } from '@Architecture/Domain';

import {
  InvalidClaimAmount,
  InvalidClaimAnswer,
  InvalidClaimDescription,
  InvalidDecidedAmount,
  InvalidDecisionNote,
  InvalidDecisionOutcome,
} from './ClaimExceptions';
import { DecisionOutcome } from './DTOs';

/**
 * A claim is opened from the check-in day, so that a traveller claims at the arrival and the payout waits for the decision (feature
 * arrival-held-payout; it was the day after the check-out, request 71), up to this many days after the check-out.
 */
export const CLAIM_WINDOW_DAYS = 14;

/** The day `days` after `date` (both `YYYY-MM-DD`), in UTC; a negative number goes back. */
export function addDays(date: string, days: number): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** Whether `today` is in the claim window of a stay from `checkIn` to `checkOut`: from its check-in day, and at most 14 days after its check-out. */
export function isInClaimWindow(checkIn: string, checkOut: string, today: string): boolean {
  return today >= checkIn && today <= addDays(checkOut, CLAIM_WINDOW_DAYS);
}

/** An amount is a whole number of cents, 1 or more. */
export function checkAmount(amount: number): IResult<number> {
  return Number.isInteger(amount) && amount >= 1 ? Result.ok(amount) : Result.fail(new InvalidClaimAmount(amount));
}

/** A description is 1 to 2,000 characters, and not only spaces. */
export function checkDescription(text: string): IResult<string> {
  const valid = text.length >= 1 && text.length <= 2000 && text.trim().length > 0;
  return valid ? Result.ok(text) : Result.fail(new InvalidClaimDescription(text.length));
}

/** An answer is a text of 1 to 2,000 characters. */
export function checkAnswerText(text: string): IResult<string> {
  return text.length >= 1 && text.length <= 2000 ? Result.ok(text) : Result.fail(new InvalidClaimAnswer(text.length));
}

/** A decision's note is 1 to 500 characters, saying why. */
export function checkDecisionNote(note: string): IResult<string> {
  return note.length >= 1 && note.length <= 500 ? Result.ok(note) : Result.fail(new InvalidDecisionNote(note.length));
}

/** An amount decided is a whole number of cents, from 1 up to the claim's amount (request 72). */
export function checkDecidedAmount(amount: number, claimAmount: number): IResult<number> {
  const valid = Number.isInteger(amount) && amount >= 1 && amount <= claimAmount;
  return valid ? Result.ok(amount) : Result.fail(new InvalidDecidedAmount(amount, claimAmount));
}

/** An outcome is the traveller, the host or rejected. */
export function checkDecisionOutcome(outcome: string): IResult<DecisionOutcome> {
  const valid = outcome === 'traveller' || outcome === 'host' || outcome === 'rejected';
  return valid ? Result.ok(outcome) : Result.fail(new InvalidDecisionOutcome(outcome));
}
