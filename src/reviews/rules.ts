import { EMAIL, PHONE } from '../conversations/contact-details';
import { RuleRefusal } from '../errors';

/** A comment or a reply: at least this many characters, counted as written, spaces included. */
export const MIN_COMMENT_LENGTH = 20;
/** A comment or a reply: at most this many characters. */
export const MAX_COMMENT_LENGTH = 2000;

/** A link: `http://`, `https://` or `www.`, whatever its case. */
const LINK = /https?:\/\/|www\./i;

/** The published review rules, as `GET /v1/review-rules` answers them. */
export const REVIEW_RULES = {
  minLength: MIN_COMMENT_LENGTH,
  maxLength: MAX_COMMENT_LENGTH,
  forbidden: ['contact-details', 'links'],
} as const;

/** The names of the rules a review breaks, in the order they are checked: when several are broken, the first one names the refusal. */
export const RULE_ORDER = ['COMMENT_TOO_SHORT', 'COMMENT_TOO_LONG', 'CONTACT_DETAILS', 'LINK'] as const;
export type ReviewRule = (typeof RULE_ORDER)[number];

/** Whether the text holds an email address or a phone number, recognised as messages recognise them. */
function hasContactDetails(text: string): boolean {
  // `search` ignores the global flag of the patterns, so their positions are never carried from one check to the next.
  return text.search(EMAIL) !== -1 || text.search(PHONE) !== -1;
}

/**
 * The first rule the text of a comment or a reply breaks, or `undefined` when it breaks none. Length is counted in characters
 * (code points), as written.
 */
export function brokenRule(text: string): ReviewRule | undefined {
  const length = Array.from(text).length;
  if (length < MIN_COMMENT_LENGTH) return 'COMMENT_TOO_SHORT';
  if (length > MAX_COMMENT_LENGTH) return 'COMMENT_TOO_LONG';
  if (hasContactDetails(text)) return 'CONTACT_DETAILS';
  if (LINK.test(text)) return 'LINK';
  return undefined;
}

/** Refuses (422, naming the rule) a comment or a reply that breaks a review rule. Nothing is written by the caller until it passes. */
export function checkText(text: string): void {
  const rule = brokenRule(text);
  if (rule !== undefined) {
    throw new RuleRefusal(rule);
  }
}
