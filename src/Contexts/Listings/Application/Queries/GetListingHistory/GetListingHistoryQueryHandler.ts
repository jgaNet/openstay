import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import {
  ListingHistoryAudience,
  ListingHistoryFact,
  ListingHistoryReader,
  ListingHistoryRole,
  ListingHistoryView,
} from '@Contexts/Listings/Domain/Listing/ListingHistory';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IAdministrators } from '@Contexts/Listings/Application/Ports/IAdministrators';
import {
  IListingBookingHistories,
  ListingBookingStory,
} from '@Contexts/Listings/Application/Ports/IListingBookingHistories';
import { IListingReviewHistory } from '@Contexts/Listings/Application/Ports/IListingReviewHistory';
import { IListingClaims } from '@Contexts/Listings/Application/Ports/IListingClaims';
import { IListingReports } from '@Contexts/Listings/Application/Ports/IListingReports';
import { IListingPeople, ListingPersonName } from '@Contexts/Listings/Application/Ports/IListingPeople';

export type GetListingHistoryQuery = { listingId: string };

/** The other contexts a listing's history reads, each through a port Listings owns (ADR 167). */
export interface ListingHistorySources {
  bookings: IListingBookingHistories;
  reviews: IListingReviewHistory;
  claims: IListingClaims;
  reports: IListingReports;
  people: IListingPeople;
}

/** The listing's own facts an administrator decides: the host and the travellers read them as Akoste's (ADR 167). */
const DECIDED_BY_ADMINISTRATORS = new Set(['ListingReinstated', 'ListingVerified', 'ListingVerificationRefused']);

/**
 * What happened at a listing, newest first (ADR 167): its own facts, its bookings and what became of each, the reviews of its
 * stays, its claims and the reports about it, gathered from each context through a port Listings owns, then told to the caller as
 * the listing's rule (`ListingHistoryAudience`) says they read it. A listing that is not there is not found; a caller who is
 * neither an administrator, nor of its host side, nor one of its travellers is refused with `ListingHistoryNotYours`.
 */
export class GetListingHistoryQueryHandler extends QueryHandler<
  IListingQueries,
  GetListingHistoryQuery,
  IResult<ListingHistoryView>
> {
  constructor(
    queries: IListingQueries,
    private readonly collaborators: ICollaborators,
    private readonly administrators: IAdministrators,
    private readonly sources: ListingHistorySources,
  ) {
    super(queries);
  }

  async execute(
    { listingId }: GetListingHistoryQuery,
    context: ExecutionContext,
  ): Promise<IResult<ListingHistoryView>> {
    const signedIn = requireSignedIn(context, 'Listings');
    if (signedIn.isFailure()) return Result.fail(signedIn.error);
    const callerId = signedIn.data.value;

    const listing = await this.queries.findView(listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const bookings = await this.sources.bookings.ofListing(listingId);
    const admins = new Map<string, Promise<boolean>>();
    const isAdministrator = (accountId: string): Promise<boolean> => {
      if (!admins.has(accountId)) admins.set(accountId, this.administrators.isAdministrator(accountId));
      return admins.get(accountId)!;
    };
    const reader = ListingHistoryAudience.readerOf({
      isAdministrator: await isAdministrator(callerId),
      isHostSide:
        listing.hostId === callerId ||
        (listing.organisationId !== null &&
          (await this.collaborators.permissionIn(callerId, listing.organisationId)) !== null),
      hasStayed: bookings.some(booking => booking.travellerId === callerId),
    });
    if (reader.isFailure()) return Result.fail(reader.error);

    const facts = await this.factsOf(listingId, listing.hostId, bookings, reader.data, isAdministrator);
    const stays = bookings.map(({ travellerId, madeAt, checkOut }) => ({ travellerId, madeAt, checkOut }));
    const told = ListingHistoryAudience.tell(reader.data, callerId, facts, stays);
    const names = await this.sources.people.namesOf(told.flatMap(fact => (fact.by.id === null ? [] : [fact.by.id])));

    return Result.ok({
      listingId,
      title: listing.title,
      readAs: reader.data,
      entries: told.map(fact => ({
        at: fact.at,
        about: fact.about,
        fact: fact.fact,
        by: { ...fact.by, name: nameOf(names.get(fact.by.id ?? ''), reader.data) },
        bookingId: fact.bookingId,
        details: fact.details,
      })),
    });
  }

  private async factsOf(
    listingId: string,
    hostId: string,
    bookings: ListingBookingStory[],
    reader: ListingHistoryReader,
    isAdministrator: (accountId: string) => Promise<boolean>,
  ): Promise<ListingHistoryFact[]> {
    const facts: ListingHistoryFact[] = [];
    const travellerOf = new Map(bookings.map(booking => [booking.bookingId, booking.travellerId]));

    for (const change of await this.queries.findChanges(listingId)) {
      const role: ListingHistoryRole =
        change.by === null ? 'akoste' : DECIDED_BY_ADMINISTRATORS.has(change.fact) ? 'administrator' : 'host';
      facts.push({
        at: change.at,
        about: 'listing',
        fact: change.fact,
        by: { role, id: change.by },
        bookingId: null,
        travellerId: null,
        details: change.details,
      });
    }

    for (const booking of bookings) {
      for (const change of booking.changes) {
        facts.push({
          at: change.at,
          about: 'booking',
          fact: `Booking${change.status.charAt(0).toUpperCase()}${change.status.slice(1)}`,
          by: { role: await roleOf(change.by, booking, hostId, isAdministrator), id: change.by },
          bookingId: booking.bookingId,
          travellerId: booking.travellerId,
          details: { checkIn: booking.checkIn, checkOut: booking.checkOut },
        });
      }
    }

    for (const review of await this.sources.reviews.ofListing(listingId)) {
      const role: ListingHistoryRole = review.kind === 'stay' ? 'traveller' : 'host';
      facts.push({
        at: review.at,
        about: 'review',
        fact: review.kind === 'stay' ? 'StayReviewed' : 'GuestReviewed',
        by: { role, id: review.authorId },
        bookingId: review.bookingId,
        travellerId: review.travellerId,
        details: { rating: review.rating, removed: review.removed },
      });
      if (review.repliedAt !== null) {
        facts.push({
          at: review.repliedAt,
          about: 'review',
          fact: 'ReviewReplied',
          by: { role: 'host', id: hostId },
          bookingId: review.bookingId,
          travellerId: review.travellerId,
          details: { removed: review.removed },
        });
      }
    }

    for (const claim of await this.sources.claims.ofBookings(bookings.map(booking => booking.bookingId))) {
      const travellerId = travellerOf.get(claim.bookingId) ?? null;
      const opener = claim.openedBy === 'traveller' ? travellerId : hostId;
      const base = { about: 'claim' as const, bookingId: claim.bookingId, travellerId };
      facts.push({
        ...base,
        at: claim.at,
        fact: 'ClaimOpened',
        by: { role: claim.openedBy, id: opener },
        details: { kind: claim.kind, amount: claim.amount },
      });
      if (claim.answer) {
        const role: ListingHistoryRole = claim.answer.by === travellerId ? 'traveller' : 'host';
        facts.push({
          ...base,
          at: claim.answer.at,
          fact: 'ClaimAnswered',
          by: { role, id: claim.answer.by },
          details: {},
        });
      }
      if (claim.decision) {
        facts.push({
          ...base,
          at: claim.decision.at,
          fact: 'ClaimDecided',
          by: { role: 'administrator', id: claim.decision.by },
          details: { outcome: claim.decision.outcome, amount: claim.decision.amount },
        });
      }
    }

    if (reader === 'administrator') {
      for (const report of await this.sources.reports.aboutListing(listingId)) {
        const base = { about: 'report' as const, bookingId: null, travellerId: null };
        facts.push({
          ...base,
          at: report.at,
          fact: 'ListingReported',
          by: { role: 'account', id: report.reporterId },
          details: { reason: report.reason },
        });
        if (report.status !== 'open' && report.closedAt !== null) {
          facts.push({
            ...base,
            at: report.closedAt,
            fact: report.status === 'upheld' ? 'ReportUpheld' : 'ReportDismissed',
            by: { role: 'administrator', id: report.closedBy },
            details: { note: report.note },
          });
        }
        if (report.appeal) {
          facts.push({
            ...base,
            at: report.appeal.madeAt,
            fact: 'ReportAppealed',
            by: { role: 'host', id: hostId },
            details: {},
          });
          if (report.appeal.status !== 'open' && report.appeal.answeredAt !== null) {
            facts.push({
              ...base,
              at: report.appeal.answeredAt,
              fact: report.appeal.status === 'confirmed' ? 'AppealConfirmed' : 'AppealReversed',
              by: { role: 'administrator', id: report.appeal.answeredBy },
              details: {},
            });
          }
        }
      }
    }
    return facts;
  }
}

/** Who changed a booking's state: its traveller, the host side, an administrator, or nobody (Akoste, on its own). */
async function roleOf(
  by: string | null,
  booking: ListingBookingStory,
  hostId: string,
  isAdministrator: (accountId: string) => Promise<boolean>,
): Promise<ListingHistoryRole> {
  if (by === null) return 'akoste';
  if (by === booking.travellerId) return 'traveller';
  if (by === hostId || by === booking.hostId) return 'host';
  return (await isAdministrator(by)) ? 'administrator' : 'host';
}

/** The name an administrator reads whole; the host side and the travellers read a first name and an initial (ADR 167). */
function nameOf(name: ListingPersonName | undefined, reader: ListingHistoryReader): string | null {
  if (!name) return null;
  const first = name.firstName.trim();
  const last = name.lastName.trim();
  if (reader === 'administrator') return [first, last].filter(Boolean).join(' ') || null;
  if (!first) return last ? `${last.charAt(0).toUpperCase()}.` : null;
  return last ? `${first} ${last.charAt(0).toUpperCase()}.` : first;
}
