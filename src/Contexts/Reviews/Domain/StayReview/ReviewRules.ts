import { IResult, Result } from '@Architecture/Domain';

import { BrokenReviewRule, InvalidReviewReportReason } from './StayReviewExceptions';

/** The published rules a comment and a host's reply are held to (feature 61). Anyone reads them: `GET /v1/review-rules`. */
export interface ReviewRulesView {
  minLength: number;
  maxLength: number;
  forbidden: string[];
}

export const REVIEW_RULES: ReviewRulesView = {
  minLength: 20,
  maxLength: 2000,
  forbidden: ['contact-details', 'links'],
};

/** The rules a text can break, by the name a refusal carries. */
export type ReviewRule = 'COMMENT_TOO_SHORT' | 'COMMENT_TOO_LONG' | 'CONTACT_DETAILS' | 'LINK';

/** The email address of request 53: a local part, an `@`, a domain, a dot and at least two letters. */
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

/** A phone number: an optional `+`, then nine digits or more, each following the one before directly or after one space or dot. */
const PHONE = /\+?\d(?:[ .]?\d){8,}/;

/** A link: `http://`, `https://` or `www.`, whatever its case. */
const LINK = /https?:\/\/|www\./i;

/**
 * The first rule the text breaks, in the order the rules are named (length, contact details, links), or `null` when it breaks none.
 * The length counts the characters as written, spaces included.
 */
export function firstBrokenRule(text: string): ReviewRule | null {
  const length = [...text].length;
  if (length < REVIEW_RULES.minLength) return 'COMMENT_TOO_SHORT';
  if (length > REVIEW_RULES.maxLength) return 'COMMENT_TOO_LONG';
  if (EMAIL.test(text) || PHONE.test(text)) return 'CONTACT_DETAILS';
  if (LINK.test(text)) return 'LINK';
  return null;
}

/** The text as written when it holds the rules, or the refusal that names the first rule it breaks. */
export function checkReviewText(text: string): IResult<string> {
  const rule = firstBrokenRule(text);
  return rule ? Result.fail(new BrokenReviewRule(rule, [...text].length)) : Result.ok(text);
}

/** Why a review is reported: 1 to 500 characters, as written. */
export function checkReportReason(reason: string): IResult<string> {
  const length = [...reason].length;
  if (length < 1 || length > 500) return Result.fail(new InvalidReviewReportReason(length));
  return Result.ok(reason);
}
