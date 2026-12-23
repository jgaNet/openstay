import { CommandHandler, ExecutionContext, IOperation, OperationStatus } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';
import { IdempotencyKey } from '@Contexts/Booking/Domain/Booking/IdempotencyKey';
import { BookingSource } from '@Contexts/Booking/Domain/Booking/BookingSource';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { HoldOnCalendar } from '@Contexts/Booking/Domain/Hold/HoldOnCalendar';
import { IHoldRepository } from '@Contexts/Booking/Domain/Hold/Ports/IHoldRepository';
import { IQuoteRepository } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteRepository';
import { IStayPrices } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { IOpenAccounts } from '@Contexts/Booking/Application/Ports/IOpenAccounts';
import { ISuspendedHosts } from '@Contexts/Booking/Application/Ports/ISuspendedHosts';
import { IDemoHosts } from '@Contexts/Booking/Application/Ports/IDemoHosts';
import { ITesters } from '@Contexts/Booking/Application/Ports/ITesters';
import { testMarkRefusal } from '@Contexts/Booking/Application/TestListings';
import { ICityNightCaps } from '@Contexts/Booking/Application/Ports/ICityNightCaps';
import { AccountIsClosed, ExampleListing, HostSuspended } from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { ITermsAcceptances } from '@Contexts/Booking/Application/Ports/ITermsAcceptances';
import { IApprovals } from '@Contexts/Booking/Application/Ports/IApprovals';
import { ITravellerCards } from '@Contexts/Booking/Application/Ports/ITravellerCards';
import { settleApproval } from '@SharedKernel/Application/Approvals';
import { termsOfBooking } from '@Contexts/Booking/Domain/Booking/BookingTerms';
import { digestOfQuote } from '@Contexts/Booking/Domain/Quote/QuoteDigest';

import { BookStayCommandEvent } from './BookStayCommandEvent';

/**
 * Books a stay from the caller's quote. At a listing that takes instant bookings it is confirmed at once; at one in
 * request mode it is a request, holding its nights until its host decides or the request expires. The calendar takes
 * the nights and the booking is made in one transaction, so that of travellers booking the same nights at once only the
 * first to write wins: the calendar's version refuses the others, the base handler reads again, and the calendar then
 * refuses them as nights not available. A key the caller already booked with answers that booking and changes nothing.
 *
 * A quote is booked once by its traveller: a command that sends no key books under the quote's own (`quote:<its id>`), so that asking
 * again for the same quote — an assistant that took a lost answer for a failure, a page sent twice — answers the booking the first
 * request made, and never refuses it as nights not available because the traveller's own booking took them (the benchmark's pilot,
 * scenario B10). A key the caller sends is kept as sent. A quote whose booking was cancelled answers that booking too: a new stay is
 * asked with a new quote.
 *
 * The nights the caller holds are theirs to book; each hold of theirs at the listing that shares a night with the stay is
 * used up, and the calendar frees its nights, before it takes the stay's, in the same transaction.
 *
 * A booking made from a quote with a promotion code takes one use of the code first, in a transaction of Pricing's own, begun
 * before this one: this transaction holds the write turn, so the use cannot join it (ADR 47). A booking this command then refuses
 * gives the use back, in a transaction of its own, so that a refused booking uses nothing.
 *
 * A booking asked for with an approval (ADR 100) uses it the same way, before its transaction: the approval must be the caller's,
 * granted, still valid, never used, for this operation and for the quote's digest as it is now — a price or a condition that
 * changed since is a mismatch. A booking the command then refuses gives the approval back.
 *
 * The booking keeps where it came from (the direct-channel storm), decided here once for every way in: a caller that is a client
 * acting for the traveller under a delegation (the execution context's `clientId`: the MCP channel, or an approval an assistant asked
 * for) books as `assistant`, whatever the command says; anyone else as the command says, a link's when it says nothing, and a value
 * outside the list is refused by name. It changes no price and no rule.
 */
export class BookStayCommandHandler extends CommandHandler<BookStayCommandEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly quotes: IQuoteRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly bookings: IBookingRepository,
    private readonly holds: IHoldRepository,
    private readonly requestTtlSeconds: number,
    private readonly paymentTtlSeconds: number,
    private readonly stayPrices: IStayPrices,
    private readonly suspended: ISuspendedHosts,
    private readonly demoHosts: IDemoHosts,
    private readonly nightCaps: ICityNightCaps,
    private readonly clock: Clock,
    private readonly termsAcceptances: ITermsAcceptances,
    private readonly approvals: IApprovals,
    private readonly cards: ITravellerCards,
    private readonly testers: ITesters,
    private readonly openAccounts: IOpenAccounts,
  ) {
    super();
  }

  /**
   * Takes the code's use before the booking's transaction and gives it back when the booking is refused. Nothing is taken when the
   * caller is not signed in, when the key was already booked (the answer is that booking), or when the quote has no code: the command
   * then decides as it always did.
   */
  override async handle(operation: IOperation<BookStayCommandEvent>): Promise<IOperation<BookStayCommandEvent>> {
    const { event, context } = operation;
    const approval = await this.approvalToUse(event, context);
    if (approval) {
      // The idempotency key says nothing the person read: it only answers a retry with the booking it made.
      const used = await this.approvals.use(
        approval.id,
        approval.accountId,
        operation.context.auth.clientId ?? null,
        'BookStay',
        { id: event.payload.quoteId, arguments: {} },
        approval.digest,
        this.clock(),
      );
      if (used.isFailure()) return operation.failed(used.error);
    }

    const booked = await this.handleWithCode(operation);
    if (approval) await settleApproval(this.approvals, approval.id, approval.accountId, booked, this.clock());
    return booked;
  }

  /**
   * The commands whose `execute()` answered the booking an earlier one made under the same key. Two requests sent at once with one key
   * both find no booking before their transaction, and both take a use of the code; the second then answers the first's booking, and
   * gives its use back.
   */
  readonly #answeredEarlier = new WeakSet<BookStayCommandEvent>();

  private async handleWithCode(operation: IOperation<BookStayCommandEvent>): Promise<IOperation<BookStayCommandEvent>> {
    const { event, context } = operation;
    const code = await this.promotionCodeToTake(event, context);
    if (!code) return super.handle(operation);

    const taken = await this.stayPrices.takeCodeUse(code.listingId, code.code);
    if (taken.isFailure()) return operation.failed(taken.error);

    const booked = await super.handle(operation);
    if (booked.status === OperationStatus.ERROR || this.#answeredEarlier.has(event)) {
      await this.stayPrices.giveBackCodeUse(code.listingId, code.code);
    }
    return booked;
  }

  /**
   * The approval the command carries, with the digest of its quote as it is now; none when the command carries none, when the caller
   * is not signed in, or when the key was already booked (the answer is that booking). A quote that is not there is left to
   * `execute()`, which refuses it as not found: the approval is then used for a digest nothing matches, and given back.
   */
  private async approvalToUse(
    { payload }: BookStayCommandEvent,
    context: ExecutionContext,
  ): Promise<{ id: string; accountId: string; digest: string } | null> {
    const accountId = context.auth.subjectId;
    if (payload.approvalId === undefined || !accountId) return null;

    const key = IdempotencyKey.from(keyOf(payload));
    if (key.isSuccess() && (await this.bookings.findByTravellerAndKey(accountId, key.data.value))) return null;

    const quote = await this.quotes.findById(payload.quoteId);
    const digest = quote
      ? digestOfQuote({
          listingId: quote.listingId,
          checkIn: quote.stay.checkIn,
          checkOut: quote.stay.checkOut,
          guests: quote.stay.guests,
          children: quote.stay.children,
          lines: quote.lines,
          currency: quote.currency.code,
          cancellationPolicy: quote.cancellationPolicy,
          code: quote.code,
        })
      : '';
    return { id: payload.approvalId, accountId, digest };
  }

  private async promotionCodeToTake(
    { payload }: BookStayCommandEvent,
    context: ExecutionContext,
  ): Promise<{ listingId: string; code: string } | null> {
    const travellerId = context.auth.subjectId;
    if (!travellerId) return null;

    const key = IdempotencyKey.from(keyOf(payload));
    if (key.isFailure()) return null;
    if (await this.bookings.findByTravellerAndKey(travellerId, key.data.value)) return null;

    const quote = await this.quotes.findById(payload.quoteId);
    if (!quote || quote.code === null) return null;
    return { listingId: quote.listingId, code: quote.code };
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: BookStayCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  /**
   * A booking sent twice at once under one key may be refused by what the first made — its nights taken, its calendar moved: the
   * refusal is then the first booking, answered to the second as the key promises.
   */
  async execute(event: BookStayCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const decided = await this.decide(event, context);
    if (decided.isSuccess() || !context.auth.subjectId) return decided;

    const key = IdempotencyKey.from(keyOf(event.payload));
    if (key.isFailure()) return decided;
    const earlier = await this.bookings.findByTravellerAndKey(context.auth.subjectId, key.data.value);
    if (!earlier) return decided;
    this.#answeredEarlier.add(event);
    return Result.ok({ id: earlier.id });
  }

  private async decide(event: BookStayCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { payload } = event;
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const made = IdempotencyKey.from(keyOf(payload));
    if (made.isFailure()) return made;
    const key = made.data;

    const earlier = await this.bookings.findByTravellerAndKey(by.data.value, key.value);
    if (earlier) {
      this.#answeredEarlier.add(event);
      return Result.ok({ id: earlier.id });
    }

    const source = context.auth.clientId ? Result.ok(BookingSource.assistant()) : BookingSource.said(payload.source);
    if (source.isFailure()) return source;

    const quote = await this.quotes.findById(payload.quoteId);
    if (!quote) return Result.fail(new NotFoundException('Booking', 'Quote not found'));

    const listing = await this.listings.findById(quote.listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));
    if (await this.suspended.isSuspended(listing.hostId)) return Result.fail(new HostSuspended());
    if (await this.demoHosts.isDemo(listing.hostId)) return Result.fail(new ExampleListing());
    // Both accounts are open, read under their locks before anything else is taken: a closing either waits for this booking and
    // finds it as a stay to come, or is read here (ADR 224, I12).
    if (!(await this.openAccounts.areOpen([by.data.value, listing.hostId]))) return Result.fail(new AccountIsClosed());
    const testMark = await testMarkRefusal(this.testers, listing.hostId, by.data.value);
    if (testMark) return Result.fail(testMark);

    // The traveller accepted the terms in force, and the booking keeps the version it was made under (request 98).
    const terms = termsOfBooking(await this.termsAcceptances.of(by.data.value));
    if (terms.isFailure()) return terms;

    const at = this.clock();
    const booking = Booking.book({
      quote,
      listing,
      traveller: by.data,
      idempotencyKey: key,
      at,
      requestTtlSeconds: this.requestTtlSeconds,
      paymentTtlSeconds: this.paymentTtlSeconds,
      termsVersion: terms.data,
      introduction: payload.introduction,
      source: source.data,
      eventType: payload.eventType,
      // Payments is asked only for a free stay whose host asks for a verified card (the free-hosting storm), and for a venue that asks a
      // deposit, which is held on that card (the event-venues storm).
      cardVerified:
        ((listing.free === true && listing.freeCardRequired) || (listing.venue?.deposit ?? 0) > 0) &&
        (await this.cards.hasVerifiedCard(by.data.value)),
    });
    if (booking.isFailure()) return booking;

    const calendar =
      (await this.calendars.findByListing(listing.id)) ??
      ListingCalendar.create({ listingId: listing.id, hostId: new Id(listing.hostId) });

    const used = (await this.holds.findRunningByTravellerAndListing(by.data.value, listing.id, at)).filter(hold =>
      hold.sharesANightWith(quote.stay.nightList),
    );
    for (const hold of used) {
      const usedUp = hold.use(booking.data._id, at);
      if (usedUp.isFailure()) return usedUp;
      HoldOnCalendar.freeNights(calendar, hold);
    }

    // A request holds its nights until it expires; a confirmed booking takes them for good.
    // A confirmed stay may not pass the city's cap for a year (feature 93); a request is not refused by it.
    // A free stay lets nothing: its nights count towards no city's cap (the free-hosting storm).
    // An event that sleeps nobody lets no bed either: its days count towards no cap (the event-venues storm).
    const uncapped = listing.free || (listing.venue !== null && quote.stay.sleepers === 0);
    const nightCap = uncapped ? null : await this.nightCaps.findNightCap(listing.city);
    const taken = calendar.take(booking.data._id, quote.stay.nightList, {
      heldUntil: booking.data.expiresAt,
      at,
      for: by.data,
      nightCap,
      uncapped,
    });
    if (taken.isFailure()) return taken;

    const savedCalendar = await this.calendars.save(calendar);
    if (savedCalendar.isFailure()) return savedCalendar;

    for (const hold of used) {
      const savedHold = await this.holds.save(hold);
      if (savedHold.isFailure()) return savedHold;
    }

    const savedBooking = await this.bookings.save(booking.data);
    if (savedBooking.isFailure()) return savedBooking;

    this.publishDomainEvents(calendar, context);
    used.forEach(hold => this.publishDomainEvents(hold, context));
    this.publishDomainEvents(booking.data, context);
    return Result.ok({ id: booking.data.id });
  }
}

/** The key a booking is made under: the caller's when it sends one, else its quote's, so that a quote is booked once. */
const keyOf = (payload: BookStayCommandEvent['payload']): unknown =>
  payload.idempotencyKey ?? `quote:${payload.quoteId}`;
