# 63. The review rules are checked by the StayReviews aggregate, and a published review is reported in Reviews and kept by Moderation

## Context

Request 61 (`conventions/storms/review-rules.yaml`): the rules are public. A comment (a traveller's review of a stay, a host's review of a
guest) and a host's reply have from 20 to 2,000 characters, counted as written, and carry no contact details (an email address or a phone
number, recognised as request 53 recognises them in messages) and no link. A review that breaks a rule is refused, naming it, with
`COMMENT_TOO_SHORT`, `COMMENT_TOO_LONG`, `CONTACT_DETAILS` or `LINK`, the first broken in that order; nothing is written. Any signed-in
account but a review's author reports a published review, once per account, with a reason of 1 to 500 characters; the report waits for
the administrators, as a report of kind `review`.

The storm decided two hot spots: the patterns are Reviews' own, not shared with Messaging's (ADR 58 and request 53 are two rules, one
each), and the report belongs to Moderation (V3), told by an integration event.

## Decision

- **The rules are one value function in Reviews' domain** (`ReviewRules.ts`): `firstBrokenRule(text)` tests the length, then the contact
  details, then the links, and names the first that holds. The comment of a traveller's review and of a guest review, and the text of a
  reply, all go through it, so the three refusals name the same rules. A refusal is `BrokenReviewRule`, whose type is the rule's name.
  The public rules are `REVIEW_RULES` and are answered by the query `GetReviewRules` (`GET /v1/review-rules`), so the words the
  refusals use and the words the rules are published in come from one place.
- **The refusal reaches the client as the operation's `ERROR`** behind the `202` that the review, guest review and reply routes already
  answer (`acceptCommand`, ADR 53). Their success answers are unchanged.
- **The report is a behaviour of the `StayReviews` aggregate**, `reportReview`, as the reply is (ADR 62). It refuses a review that is not
  published on the day asked to anyone but its author (`NotFound`, as the review does not exist for them), refuses the author
  (`CannotReportThisReview`), checks the reason (`InvalidReviewReportReason`), and refuses a second report by the same account
  (`ReviewAlreadyReported`). The aggregate keeps the reports, one row per report in `stay_review_reports` with a unique
  (review, reporter), stored in the same write as the reviews, and each report keeps the id it is born with here.
- **Moderation keeps the report.** `reportReview` records `ReviewReported`; a policy on it publishes the integration event
  `ReviewReported` (SharedKernel, `ReviewIntegrationEvents.ts`) carrying the report's id, the review, its kind (`stay` or `guest`), the
  stay, its author, its reporter, the reason and when. Moderation opens a report of kind `review` on that id. The relationship Reviews →
  Moderation is declared in the domain map, `published-language` and `anti-corruption-layer`, over the integration event.
- **Reviews does not hide a reported review.** A report changes nothing a reader sees: the review stays as it is, for everyone, until an
  administrator closes the report.

## Consequences

- Reviews' rules and Messaging's contact-details patterns are two copies of one idea (request 53 and request 61 share the words, not the
  code), by the storm's decision. A change to what counts as a phone number is made in each context that holds it.
- The refusals `InvalidComment` and `InvalidReply` are replaced by the rule names; a client that matched the old names matches the new ones.
- Stored comments are not re-checked by the rules when rebuilt: the rules apply to what is written after them, and a review written before
  them keeps its text.
