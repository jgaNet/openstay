# 62. The host replies once to a traveller's published review, on the review in the StayReviews aggregate

## Context

Request 60 (`conventions/storms/host-replies.yaml`): the host of the reviewed listing, or a manager of its organisation, replies to a
traveller's review of that listing, with a text of 20 to 2,000 characters. Only a published review can be replied to (ADR 60: both reviews
of the stay are written, or the window closed 14 days after the check-out). A review has one reply at most, which never changes; a host's
review of a guest has no reply, and the traveller replies to nothing. The reply shows with the review wherever the review shows.

The reviews are kept as one `StayReviews` aggregate per booking, each review written once and versioned (ADR 60), and publication is a rule
of the read (`isPublished`). The host's permission over a listing is answered by `IListingHosts`, owned by Reviews (ADR 60).

## Decision

- **The reply is a behaviour of the `StayReviews` aggregate, on the traveller's review** (the storm's hot spot, *One, final?*).
  `replyToTravellerReview` refuses a review id that is not the traveller's review (`ReviewNotReplyable`), a stay whose two reviews are not
  published on the day asked (`ReviewNotPublished`, the rule `isPublished` of ADR 60), a review that has a reply (`ReviewAlreadyReplied`),
  and a text outside 20 to 2,000 characters (`InvalidReply`). It stores the reply on the traveller's review with its instant, and records
  `ReviewReplied`, the only event it adds. The reply is never changed, so it is one fact on the review.
- **The reply is stored beside the traveller's review**, in two nullable columns of `stay_reviews` (`reply_text`, `reply_created_at`), added
  with `ADD COLUMN IF NOT EXISTS` so a database declared before this change gains them. The row keeps one version: a second reply, sent at the
  same moment as the first, conflicts on the version, and the base handler re-reads and re-decides, so the second is refused as
  `ReviewAlreadyReplied` (CONC-OPTIMISTIC).
- **The command `ReplyToReview` is found by the review's id.** The repository answers `findByReview(reviewId)`, which loads the aggregate that
  holds either review; it is a load, not an identity handed out. A review with no stay is a not-found.
- **Who may reply is decided by the handler through `IListingHosts`**, as the guest review's is (ADR 60): the listing's host, or a manager of
  its organisation. Any other signed-in account, the traveller included, is refused with `NotTheListingHost`. Reviews reads the listing from
  the aggregate's own `listingId`, so it asks Listings and Accounts about the listing the review is of, not the caller's.
- **No new context or relationship.** The link Listings → Reviews (`ListingHosts`) already carries the question, so the domain map is
  unchanged.
- **The reads show the reply with the review.** `GET /v1/listings/{id}/reviews` and `GET /v1/bookings/{id}/reviews` give the traveller's
  review a `reply` of `{ text, createdAt }` or `null`. A reply exists only on a published review, so the reply is public exactly when its
  review is.
- **The route** is `POST /reviews/{id}/reply` with the body `{ text }`: the transport checks `type` and `required` only; the length of the
  text is the review's to refuse with `InvalidReply` (API-BODY-SHAPE). It is accepted at once and its outcome followed by the operation
  (`acceptCommand`, ADR 53).

## Consequences

- A review is replied to at most once, and the refusals name the rule they come from: `ReviewNotReplyable`, `ReviewNotPublished`,
  `ReviewAlreadyReplied`, `InvalidReply`, `NotTheListingHost`.
- `ReviewReplied` is recorded and published from the aggregate with the reply; no context subscribes to it yet. A notice to the traveller
  would be a policy on it, decided when it is wanted.
- A manager of the listing's organisation replies on the same terms as its host, through the facts `IListingHosts` already answers.
