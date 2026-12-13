import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { UnknownBookingSource } from './BookingExceptions';

/** Where a booking came from, as the site and the widget say it, or `assistant` for one made through an assistant. */
export type BookingSourceName = 'hostPage' | 'widget' | 'search' | 'link' | 'assistant';

/**
 * Where a booking came from (the direct-channel storm): the host's page, the widget on the host's own site, Port Ouvert's search, or
 * a link — any other way in, and a booking that says nothing. A booking made through an assistant is the assistant's, whatever it
 * says. It is a statistic for the host and nothing else: never shown to the traveller, never a price or a rule, and unproven, as
 * the client says it.
 */
export class BookingSource extends ValueObject<BookingSourceName> {
  /** The sources a client may say, in the order the host's figures list them. */
  static readonly SAID: readonly BookingSourceName[] = ['hostPage', 'widget', 'search', 'link'];
  /** Every source, in the order the host's figures list them. */
  static readonly ALL: readonly BookingSourceName[] = [...BookingSource.SAID, 'assistant'];

  /** The source a client said: one of `SAID`, `link` when it said none; any other value is refused. */
  static said(raw: unknown): IResult<BookingSource> {
    if (raw === undefined || raw === null) return Result.ok(BookingSource.link());
    if (!BookingSource.SAID.includes(raw as BookingSourceName)) return Result.fail(new UnknownBookingSource(raw));
    return Result.ok(new BookingSource(raw as BookingSourceName));
  }

  /** A booking that says nothing of where it came from: a link's. */
  static link(): BookingSource {
    return new BookingSource('link');
  }

  /** A booking made through an assistant, a client acting for the traveller under a delegation. */
  static assistant(): BookingSource {
    return new BookingSource('assistant');
  }

  /** A source as stored: one of `ALL`, or a programming error. */
  static fromStored(raw: string): BookingSource {
    if (!BookingSource.ALL.includes(raw as BookingSourceName))
      throw new Error(`A booking holds an unknown source: ${raw}`);
    return new BookingSource(raw as BookingSourceName);
  }
}
