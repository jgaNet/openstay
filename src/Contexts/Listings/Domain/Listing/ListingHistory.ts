import { IResult, Result } from '@Architecture/Domain';

import { ListingChangeDetail } from './ListingChange';
import { ListingHistoryNotYours } from './ListingExceptions';

/** Who reads a listing's history, and so what of it they read (ADR 167). */
export type ListingHistoryReader = 'administrator' | 'host' | 'traveller';

/**
 * Who made a change, as the history tells it: the listing's host side, one of its travellers, an administrator, Akoste on its own
 * (the application, moderation, or an administrator's decision as the host and the travellers read it), or another account (one who
 * reported the listing, as an administrator reads it).
 */
export type ListingHistoryRole = 'host' | 'traveller' | 'administrator' | 'akoste' | 'account';

/** What an entry is about: the listing itself, one of its bookings, a review of a stay, a claim, a report (ADR 167). */
export type ListingHistorySubject = 'listing' | 'booking' | 'review' | 'claim' | 'report';

/**
 * One thing that happened at a listing, before it is told to a reader: the fact by its public name, when (`null` when the store
 * never knew), who made it, the booking it is about and the traveller of that booking, if any, and its details.
 */
export interface ListingHistoryFact {
  at: string | null;
  about: ListingHistorySubject;
  fact: string;
  by: { role: ListingHistoryRole; id: string | null };
  bookingId: string | null;
  travellerId: string | null;
  details: Record<string, ListingChangeDetail>;
}

/** A stay asked for or booked at the listing: whose, when it was made and when it ends, to tell a traveller what happened during it. */
export interface ListingStayWindow {
  travellerId: string;
  madeAt: string;
  checkOut: string;
}

/** An entry of the history as a reader reads it: the fact as it is told to them, the person named when they may know who. */
export interface ListingHistoryEntryView {
  at: string | null;
  about: ListingHistorySubject;
  fact: string;
  by: { role: ListingHistoryRole; id: string | null; name: string | null };
  bookingId: string | null;
  details: Record<string, ListingChangeDetail>;
}

/** A listing's history, newest first, as one reader reads it (ADR 167). */
export interface ListingHistoryView {
  listingId: string;
  title: string;
  readAs: ListingHistoryReader;
  entries: ListingHistoryEntryView[];
}

/** The most entries a history answers: the latest ones (ADR 167). */
export const MOST_LISTING_HISTORY_ENTRIES = 500;

/** What Akoste decided about a listing, by an administrator: the host and the travellers read it as Akoste's (ADR 167). */
const DECISIONS = new Set(['ListingReinstated', 'ListingVerified', 'ListingVerificationRefused']);

/** What a traveller reads of the listing itself, when it happened while they held a stay there to come (ADR 167). */
const TOLD_TO_TRAVELLERS = new Set([
  'ListingSuspended',
  'ListingSuspendedByModeration',
  'ListingReinstated',
  'ListingModerationSuspensionLifted',
  'ListingArchived',
]);

/** The details only an administrator reads: an administrator's own note on a decision. */
const ADMINISTRATORS_ONLY_DETAILS = ['note'] as const;

/**
 * The rule of who reads a listing's history and what of it (ADR 167): an administrator reads everything; the host side reads
 * everything but the reports, and Akoste's decisions without who made them; a traveller reads their own stays there, and the
 * listing suspended, reinstated or archived while they held a stay to come; anyone else reads nothing.
 */
export class ListingHistoryAudience {
  /** Who the caller reads the history as, or `ListingHistoryNotYours`: an administrator first, then the host side, then a traveller. */
  static readerOf(caller: {
    isAdministrator: boolean;
    isHostSide: boolean;
    hasStayed: boolean;
  }): IResult<ListingHistoryReader> {
    if (caller.isAdministrator) return Result.ok('administrator');
    if (caller.isHostSide) return Result.ok('host');
    if (caller.hasStayed) return Result.ok('traveller');
    return Result.fail(new ListingHistoryNotYours());
  }

  /** The facts `reader` reads, newest first and the undated last, the latest `MOST_LISTING_HISTORY_ENTRIES`, told as they read them. */
  static tell(
    reader: ListingHistoryReader,
    readerId: string,
    facts: ListingHistoryFact[],
    stays: ListingStayWindow[],
  ): ListingHistoryFact[] {
    const read = facts.filter(fact => ListingHistoryAudience.reads(reader, readerId, fact, stays));
    const told = read.map(fact => ListingHistoryAudience.toldTo(reader, fact));
    return newestFirst(told).slice(0, MOST_LISTING_HISTORY_ENTRIES);
  }

  private static reads(
    reader: ListingHistoryReader,
    readerId: string,
    fact: ListingHistoryFact,
    stays: ListingStayWindow[],
  ): boolean {
    if (reader === 'administrator') return true;
    if (fact.about === 'report') return false;
    if (fact.about === 'review' && fact.details.removed === true) return false;
    if (reader === 'host') return true;

    if (fact.about !== 'listing') return fact.travellerId === readerId;
    if (!TOLD_TO_TRAVELLERS.has(fact.fact) || fact.at === null) return false;
    const at = fact.at;
    return stays.some(stay => stay.travellerId === readerId && stay.madeAt <= at && at.slice(0, 10) < stay.checkOut);
  }

  private static toldTo(reader: ListingHistoryReader, fact: ListingHistoryFact): ListingHistoryFact {
    if (reader === 'administrator') return fact;
    const details = { ...fact.details };
    for (const key of ADMINISTRATORS_ONLY_DETAILS) delete details[key];
    const byAkoste = fact.by.role === 'administrator' || DECISIONS.has(fact.fact);
    return { ...fact, details, by: byAkoste ? { role: 'akoste', id: null } : fact.by };
  }
}

/** Newest first, the undated last; two facts of the same time keep the reverse of the order they were given in. */
function newestFirst(facts: ListingHistoryFact[]): ListingHistoryFact[] {
  return facts
    .map((fact, index) => ({ fact, index }))
    .sort((a, b) => {
      if (a.fact.at === b.fact.at) return b.index - a.index;
      if (a.fact.at === null) return 1;
      if (b.fact.at === null) return -1;
      return a.fact.at < b.fact.at ? 1 : -1;
    })
    .map(each => each.fact);
}
