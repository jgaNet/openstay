import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import { Bookings } from '../bookings/bookings';
import { clockIso, clockNow } from '../clock';
import { Refusal } from '../errors';
import { inTransaction } from '../transactions';
import { checkText } from './rules';
import { REVIEW_NOT_UPHELD } from '../moderation/moderation';
import { reviewsPublished } from './reviews';

/** What the host, or a manager of the listing's organisation, sends as the reply to a review: its text, 20 to 2,000 characters. */
export interface ReplyInput {
  text: string;
}

/**
 * The replies hosts write to the reviews travellers write of their stays. The host of the reviewed listing, or a manager of its
 * organisation, replies to a traveller's review once it is published (see `reviewsPublished`), once: the reply never changes. A
 * reply is shown with its review wherever the review is shown (see `Reviews`). A host's review of a guest has no reply.
 */
export class ReviewReplies {
  constructor(
    private readonly database: Database,
    private readonly bookings: Bookings,
  ) {}

  /**
   * Writes the reply to a traveller's review, and answers its id. A review id that is not a traveller's review (an unknown id, or
   * the id of a host's review of a guest) is a 404, and so is a stay the caller may not see (see `Bookings.visible`). Anyone who may
   * see the stay but does not decide its requests (the traveller included) is refused (403). A review not yet published is refused
   * (409), and so is one already replied to. A text that breaks a review rule is refused (422, naming the rule) after the caller's
   * check and before the state checks, and nothing is written. The check and the write share one transaction, so of two replies
   * sent at the same moment, one is written and the other is refused.
   */
  async write(reviewId: string, callerId: string, input: ReplyInput): Promise<string> {
    const id = randomUUID();
    await inTransaction(this.database, async () => {
      const now = clockNow();
      const review = (await this.database
        .prepare(`SELECT booking_id FROM reviews WHERE id = ? AND ${REVIEW_NOT_UPHELD('reviews.id')}`)
        .get(reviewId)) as { booking_id: string } | undefined;
      if (review === undefined) {
        throw new Refusal(404, 'there is no such review');
      }
      const row = await this.bookings.visible(review.booking_id, callerId);
      if (!(await this.bookings.decides(row, callerId))) {
        throw new Refusal(403, 'only the host or a manager of the listing replies to a review');
      }
      checkText(input.text);
      if (!(await reviewsPublished(this.database, row, now))) {
        throw new Refusal(409, 'a review is replied to once it is published');
      }
      const earlier = await this.database
        .prepare('SELECT 1 AS found FROM review_replies WHERE review_id = ?')
        .get(reviewId);
      if (earlier !== undefined) {
        throw new Refusal(409, 'the review has already been replied to');
      }
      await this.database
        .prepare(`INSERT INTO review_replies (id, review_id, author_id, text, created_at) VALUES (?, ?, ?, ?, ?)`)
        .run(id, reviewId, callerId, input.text, clockIso());
    });
    return id;
  }
}
