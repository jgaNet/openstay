import { AggregateRoot, Id, IResult, NotFoundException, Result } from '@Architecture/Domain';

import {
  AgendaOrigin,
  BookedElsewhereInput,
  JOURNEY_MODES,
  REMINDER_MINUTES,
  JourneyEnds,
  JourneyEndsInput,
  JourneyMode,
  PlaceInput,
  EntrySource,
  StageInput,
  PassedProposal,
  TRIP_COMMENT_MAX,
  TRIP_LIMITS,
  TripMember,
  TripReview,
  TripPlace,
  TripSnapshot,
  SuggestionInput,
  TripStage,
  TripSuggestion,
  TripVisit,
  VisitInput,
} from './DTOs';
import {
  BookingAttachedEvent,
  BookingDetachedEvent,
  CompanionInvitedEvent,
  InvitationRenewedEvent,
  JourneyEndsSetEvent,
  VisitReminderDueEvent,
  VisitReminderSetEvent,
  MemberJoinedEvent,
  MemberLeftEvent,
  TripMemberRemovedEvent,
  StageAddedEvent,
  StageBookingCancelledEvent,
  StageChangedEvent,
  StageDatesFollowedEvent,
  StageRemovedEvent,
  StageRescheduledEvent,
  TripCalendarLinkRenewedEvent,
  TripChangedEvent,
  TripCreatedEvent,
  TripDeletedEvent,
  TripReviewedEvent,
  TripSharedEvent,
  TripUnsharedEvent,
  VisitChangedEvent,
  VisitMarkedDoneEvent,
  VisitDetachedEvent,
  VisitRemovedEvent,
  VisitsAddedEvent,
  VisitsSuggestedEvent,
  SuggestionKeptEvent,
  ProposalPassedEvent,
  SuggestionPassedEvent,
} from './TripEvents';
import {
  BookingAlreadyAttached,
  BookingDatesDiffer,
  TooManyInvitations,
  InvalidJourneyEnd,
  InvalidTripRating,
  TripCommentTooLong,
  TripNotOverYet,
  InvalidReminder,
  InvalidSuggestion,
  InvalidVisit,
  NotATripMember,
  NotTheTripOwner,
  NotYourBooking,
  OwnerCannotLeave,
  StageBookedOnAkoste,
  StageOutsideTrip,
  StagesOverlap,
  SuggestionOutsideStage,
  TooManyStages,
  TooManySuggestions,
  TooManyVisits,
  TripFull,
  VisitOutsideTrip,
  VisitInThePast,
} from './TripExceptions';
import { planStageMove, StageMoveInput, StageMovePlan } from './StageMove';
import {
  addDays,
  checkBookedElsewhere,
  checkStageGuide,
  checkName,
  checkPlace,
  isTimeOfDay,
  checkProposalId,
  checkSpan,
  checkStage,
  checkVisit,
  daysBetween,
} from './TripRules';

/** A booking as the trip is told it, to attach it to a stage. */
export interface BookingToAttach {
  bookingId: string;
  travellerId: string;
  checkIn: string;
  checkOut: string;
}

/** A member's reminders without the one of a visit. */
import { DEFAULT_REMINDER_ZONE, instantOf, ringOf } from './VisitReminders';

function withoutVisit<T>(reminders: Record<string, T>, visitId: string): Record<string, T> {
  return Object.fromEntries(Object.entries(reminders).filter(([id]) => id !== visitId));
}

/**
 * A traveller's trip (ADR 179): a stay in one place or several in turn, as its members prepare it. The trip is the consistency boundary of its stages, its
 * visits and its members: two stages never share a night, a visit falls on a day of the trip, and it holds at most 20 stages, 300
 * visits and 20 members. Every member changes its stages and visits; only its owner removes a member, renews its invitation or
 * deletes it. A stage follows the booking attached to it without erasing anything. Its id is born here.
 */
export class Trip extends AggregateRoot {
  #name: string;
  readonly #ownerId: string;
  #from: string;
  #to: string;
  #invitation: string;
  #members: TripMember[];
  #stages: TripStage[];
  #visits: TripVisit[];
  #suggestions: TripSuggestion[];
  #fromAgendas: AgendaOrigin[];
  #passed: PassedProposal[];
  #invitationsSent: string[];
  #shareKey: string | null;
  #deleted: boolean;
  readonly #createdAt: string;

  private constructor(id: Id, version: number, s: Omit<TripSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.#name = s.name;
    this.#ownerId = s.ownerId;
    this.#from = s.from;
    this.#to = s.to;
    this.#invitation = s.invitation;
    this.#members = s.members;
    this.#stages = s.stages;
    this.#visits = s.visits;
    this.#suggestions = s.suggestions ?? [];
    this.#fromAgendas = s.fromAgendas ?? [];
    this.#passed = s.passed ?? [];
    this.#invitationsSent = s.invitationsSent ?? [];
    this.#shareKey = s.shareKey ?? null;
    this.#deleted = s.deleted;
    this.#createdAt = s.createdAt;
  }

  /**
   * Plans a trip: its name and its stages, if any (a trip planned by the assistant, kept in one go). Its days are those given, or else those of its stages;
   * a trip with neither is refused. Its owner is its first member, with a calendar link of their own.
   */
  static plan(input: {
    ownerId: string;
    name: string;
    from?: string | null;
    to?: string | null;
    stages?: StageInput[];
    invitation: string;
    calendarSecret: string;
    at: Date;
  }): IResult<Trip> {
    const name = checkName(input.name);
    if (name.isFailure()) return name;

    const given = input.stages ?? [];
    if (given.length > TRIP_LIMITS.stages) return Result.fail(new TooManyStages());
    const stages: TripStage[] = [];
    for (const each of given) {
      const stage = checkStage(each);
      if (stage.isFailure()) return stage;
      stages.push({
        id: Id.generate().value,
        place: stage.data.place,
        checkIn: stage.data.checkIn,
        checkOut: stage.data.checkOut,
        bookingId: null,
        bookingCancelled: false,
        bookedElsewhere: null,
        guide: null,
        addedBy: input.ownerId,
      });
    }
    const overlap = overlapOf(stages);
    if (overlap) return Result.fail(new StagesOverlap(overlap.checkIn, overlap.checkOut));

    const from = input.from ?? (stages.length ? stages.map(s => s.checkIn).sort()[0] : null);
    const to =
      input.to ??
      (stages.length
        ? stages
            .map(s => s.checkOut)
            .sort()
            .reverse()[0]
        : null);
    const span = checkSpan(from ?? '', to ?? '');
    if (span.isFailure()) return span;
    const outside = stages.find(s => s.checkIn < span.data.from || s.checkOut > span.data.to);
    if (outside) return Result.fail(new StageOutsideTrip(outside.checkIn, outside.checkOut));

    const at = input.at.toISOString();
    const trip = new Trip(Id.generate(), 0, {
      name: name.data,
      ownerId: input.ownerId,
      from: span.data.from,
      to: span.data.to,
      invitation: input.invitation,
      members: [{ accountId: input.ownerId, joinedAt: at, calendarSecret: input.calendarSecret }],
      stages: sortStages(stages),
      visits: [],
      suggestions: [],
      fromAgendas: [],
      passed: [],
      shareKey: null,
      deleted: false,
      createdAt: at,
    });
    trip.record(
      TripCreatedEvent.set({
        tripId: trip._id.value,
        by: input.ownerId,
        at,
        name: name.data,
        from: span.data.from,
        to: span.data.to,
        stages: stages.length,
      }),
    );
    return Result.ok(trip);
  }

  /** Rebuilds a trip from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: TripSnapshot): Trip {
    const { id, version, ...rest } = snapshot;
    if (!Array.isArray(rest.members) || !Array.isArray(rest.stages) || !Array.isArray(rest.visits) || !rest.ownerId) {
      throw new Error(`Corrupted trip ${id}`);
    }
    return new Trip(new Id(id), version, rest);
  }

  get id(): string {
    return this._id.value;
  }

  get deleted(): boolean {
    return this.#deleted;
  }

  /** Whether an account is a member of the trip, which is still there. */
  isMember(accountId: string): boolean {
    return !this.#deleted && this.#members.some(m => m.accountId === accountId);
  }

  /** Changes the trip's name and days; its stages and visits must still fall within them. */
  change(input: { by: string; name?: string; from?: string; to?: string; at: Date }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    const name = checkName(input.name ?? this.#name);
    if (name.isFailure()) return name;
    const span = checkSpan(input.from ?? this.#from, input.to ?? this.#to);
    if (span.isFailure()) return span;
    const outside = this.#stages.find(s => s.checkIn < span.data.from || s.checkOut > span.data.to);
    if (outside) return Result.fail(new StageOutsideTrip(outside.checkIn, outside.checkOut));
    const away = this.#visits.find(v => v.day < span.data.from || v.day > span.data.to);
    if (away) return Result.fail(new VisitOutsideTrip(away.day));

    this.#name = name.data;
    this.#from = span.data.from;
    this.#to = span.data.to;
    this.record(
      TripChangedEvent.set({
        tripId: this.id,
        by: input.by,
        at: input.at.toISOString(),
        ...span.data,
        name: name.data,
      }),
    );
    return Result.ok(this.id);
  }

  /** Deletes the trip: only its owner does. */
  delete(input: { by: string; at: Date }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    if (input.by !== this.#ownerId) return Result.fail(new NotTheTripOwner());
    this.#deleted = true;
    this.record(TripDeletedEvent.set({ tripId: this.id, by: input.by, at: input.at.toISOString() }));
    return Result.ok(this.id);
  }

  /** Adds a stage: within the trip's days, sharing no night with another. */
  addStage(input: StageInput & { by: string; at: Date }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    if (this.#stages.length >= TRIP_LIMITS.stages) return Result.fail(new TooManyStages());
    const stage = checkStage(input);
    if (stage.isFailure()) return stage;
    const fits = this.#fits(stage.data.checkIn, stage.data.checkOut, null);
    if (fits.isFailure()) return fits;

    const id = Id.generate().value;
    this.#stages = sortStages([
      ...this.#stages,
      {
        id,
        ...stage.data,
        bookingId: null,
        bookingCancelled: false,
        bookedElsewhere: null,
        guide: null,
        addedBy: input.by,
      },
    ]);
    this.record(
      StageAddedEvent.set({
        tripId: this.id,
        by: input.by,
        at: input.at.toISOString(),
        stageId: id,
        checkIn: stage.data.checkIn,
        checkOut: stage.data.checkOut,
      }),
    );
    return Result.ok(id);
  }

  /**
   * Changes a stage's place or dates, or says its nights were booked outside Akoste (`bookedElsewhere`, null when they no longer
   * are), or what is worth knowing there (`guide`, null or empty to clear it). A stage with a booking keeps the booking's dates,
   * and is not booked elsewhere as well.
   */
  changeStage(input: {
    by: string;
    stageId: string;
    place?: StageInput['place'];
    checkIn?: string;
    checkOut?: string;
    bookedElsewhere?: BookedElsewhereInput | null;
    guide?: string | null;
    at: Date;
  }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    const current = this.#stage(input.stageId);
    if (current.isFailure()) return current;
    const stage = checkStage({
      place: input.place ?? current.data.place,
      checkIn: input.checkIn ?? current.data.checkIn,
      checkOut: input.checkOut ?? current.data.checkOut,
    });
    if (stage.isFailure()) return stage;
    const moved = stage.data.checkIn !== current.data.checkIn || stage.data.checkOut !== current.data.checkOut;
    if (moved && current.data.bookingId && !current.data.bookingCancelled) {
      return Result.fail(new BookingDatesDiffer(current.data.bookingId));
    }
    const fits = this.#fits(stage.data.checkIn, stage.data.checkOut, input.stageId);
    if (fits.isFailure()) return fits;
    let bookedElsewhere = current.data.bookedElsewhere ?? null;
    if (input.bookedElsewhere !== undefined) {
      if (input.bookedElsewhere === null) bookedElsewhere = null;
      else {
        if (current.data.bookingId && !current.data.bookingCancelled) {
          return Result.fail(new StageBookedOnAkoste(current.data.bookingId));
        }
        const checked = checkBookedElsewhere(input.bookedElsewhere);
        if (checked.isFailure()) return checked;
        bookedElsewhere = checked.data;
      }
    }

    let guide = current.data.guide ?? null;
    if (input.guide !== undefined) {
      const checked = checkStageGuide(input.guide);
      if (checked.isFailure()) return checked;
      guide = checked.data;
    }

    this.#stages = sortStages(
      this.#stages.map(s => (s.id === input.stageId ? { ...s, ...stage.data, bookedElsewhere, guide } : s)),
    );
    this.record(
      StageChangedEvent.set({
        tripId: this.id,
        by: input.by,
        at: input.at.toISOString(),
        stageId: input.stageId,
        checkIn: stage.data.checkIn,
        checkOut: stage.data.checkOut,
      }),
    );
    return Result.ok(input.stageId);
  }

  /**
   * Moves a stage, and with it what the member asks to follow (ADR 228): the other stages kept, shifted or adjusted, the trip's days
   * widened if asked, the visits of the moved stages' nights moved unless asked not to. Whole or refused whole, by the rule its
   * preview answers (`planStageMove`); asked again with the same dates, it moves nothing and records nothing.
   */
  rescheduleStage(input: StageMoveInput & { by: string; at: Date }): IResult<StageMovePlan> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    const plan = planStageMove(this.#movable(), input);
    if (plan.isFailure()) return plan;
    const { stagesMoved, visitsMoved, tripDays } = plan.data;
    if (!stagesMoved.length && !visitsMoved.length && !tripDays) return plan;

    this.#from = plan.data.from;
    this.#to = plan.data.to;
    this.#stages = sortStages(plan.data.stages);
    this.#visits = sortVisits(plan.data.visits);
    this.record(
      StageRescheduledEvent.set({
        tripId: this.id,
        by: input.by,
        at: input.at.toISOString(),
        stageId: input.stageId,
        stages: stagesMoved.map(moved => ({ stageId: moved.stageId, ...moved.after })),
        visits: visitsMoved.map(moved => ({ visitId: moved.visitId, day: moved.after })),
        from: plan.data.from,
        to: plan.data.to,
      }),
    );
    return plan;
  }

  #movable() {
    return { from: this.#from, to: this.#to, stages: this.#stages, visits: this.#visits };
  }

  /** Removes a stage; the visits on its days stay, they belong to the trip's days. */
  removeStage(input: { by: string; stageId: string; at: Date }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    const current = this.#stage(input.stageId);
    if (current.isFailure()) return current;
    this.#stages = this.#stages.filter(s => s.id !== input.stageId);
    this.#suggestions = this.#suggestions.filter(s => s.stageId !== input.stageId);
    this.#passed = this.#passed.filter(p => p.stageId !== input.stageId);
    this.record(
      StageRemovedEvent.set({ tripId: this.id, by: input.by, at: input.at.toISOString(), stageId: input.stageId }),
    );
    return Result.ok(input.stageId);
  }

  /**
   * Attaches a booking to a stage: by the booking's own traveller, to a stage of its dates, once in the trip. A stage booked elsewhere
   * is now booked on Akoste instead.
   */
  attachBooking(input: { by: string; stageId: string; booking: BookingToAttach; at: Date }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    const stage = this.#stage(input.stageId);
    if (stage.isFailure()) return stage;
    const { booking } = input;
    if (booking.travellerId !== input.by) return Result.fail(new NotYourBooking(booking.bookingId));
    if (stage.data.bookingId === booking.bookingId) return Result.ok(input.stageId);
    if (this.#stages.some(s => s.bookingId === booking.bookingId)) {
      return Result.fail(new BookingAlreadyAttached(booking.bookingId));
    }
    if (booking.checkIn !== stage.data.checkIn || booking.checkOut !== stage.data.checkOut) {
      return Result.fail(new BookingDatesDiffer(booking.bookingId));
    }
    this.#stages = this.#attached(input.stageId, booking.bookingId);
    this.record(
      BookingAttachedEvent.set({
        tripId: this.id,
        by: input.by,
        at: input.at.toISOString(),
        stageId: input.stageId,
        bookingId: booking.bookingId,
      }),
    );
    return Result.ok(input.stageId);
  }

  /**
   * A booking was made for the dates of a stage of the traveller's (ADR 179): the first such stage with no booking, and not booked
   * elsewhere, takes it. A booking
   * already in the trip, or no such stage, changes nothing. Answers whether it was attached.
   */
  takeBooking(input: { booking: BookingToAttach; at: Date }): boolean {
    const { booking } = input;
    if (!this.isMember(booking.travellerId)) return false;
    if (this.#stages.some(s => s.bookingId === booking.bookingId)) return false;
    const stage = this.#stages.find(
      s =>
        s.bookingId === null && !s.bookedElsewhere && s.checkIn === booking.checkIn && s.checkOut === booking.checkOut,
    );
    if (!stage) return false;
    this.#stages = this.#attached(stage.id, booking.bookingId);
    this.record(
      BookingAttachedEvent.set({
        tripId: this.id,
        by: booking.travellerId,
        at: input.at.toISOString(),
        stageId: stage.id,
        bookingId: booking.bookingId,
      }),
    );
    return true;
  }

  /** Detaches a stage's booking; the stage stays. */
  detachBooking(input: { by: string; stageId: string; at: Date }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    const stage = this.#stage(input.stageId);
    if (stage.isFailure()) return stage;
    const bookingId = stage.data.bookingId;
    if (!bookingId) return Result.ok(input.stageId);
    this.#stages = this.#stages.map(s =>
      s.id === input.stageId ? { ...s, bookingId: null, bookingCancelled: false } : s,
    );
    this.record(
      BookingDetachedEvent.set({
        tripId: this.id,
        by: input.by,
        at: input.at.toISOString(),
        stageId: input.stageId,
        bookingId,
      }),
    );
    return Result.ok(input.stageId);
  }

  /**
   * Booking said the booking was cancelled, or that a request was withdrawn, declined or expired and will never be a stay (the
   * withdraw-a-request storm): its stage stays, marked so, with its visits. Said twice, recorded once.
   */
  bookingCancelled(input: { bookingId: string; at: Date }): boolean {
    const stage = this.#stages.find(s => s.bookingId === input.bookingId && !s.bookingCancelled);
    if (!stage || this.#deleted) return false;
    this.#stages = this.#stages.map(s => (s.id === stage.id ? { ...s, bookingCancelled: true } : s));
    this.record(
      StageBookingCancelledEvent.set({
        tripId: this.id,
        stageId: stage.id,
        bookingId: input.bookingId,
        at: input.at.toISOString(),
      }),
    );
    return true;
  }

  /**
   * Booking said the booking moved to other dates: its stage follows, and the trip's days widen to hold it. A fact is not refused: the
   * stage may then share a night with another, which the members see and settle. Said twice, recorded once.
   */
  bookingMoved(input: { bookingId: string; checkIn: string; checkOut?: string; at: Date }): boolean {
    const stage = this.#stages.find(s => s.bookingId === input.bookingId);
    if (!stage || this.#deleted) return false;
    const checkOut = input.checkOut ?? addDays(input.checkIn, daysBetween(stage.checkIn, stage.checkOut));
    if (stage.checkIn === input.checkIn && stage.checkOut === checkOut) return false;
    this.#stages = sortStages(
      this.#stages.map(s => (s.id === stage.id ? { ...s, checkIn: input.checkIn, checkOut } : s)),
    );
    if (input.checkIn < this.#from) this.#from = input.checkIn;
    if (checkOut > this.#to) this.#to = checkOut;
    this.record(
      StageDatesFollowedEvent.set({
        tripId: this.id,
        stageId: stage.id,
        bookingId: input.bookingId,
        checkIn: input.checkIn,
        checkOut,
        at: input.at.toISOString(),
      }),
    );
    return true;
  }

  /** Adds visits in one go, all or none: each on a day of the trip, 300 at most in the trip. Answers their ids. */
  addVisits(input: { by: string; visits: VisitInput[]; at: Date }): IResult<string[]> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    if (input.visits.length === 0) return Result.fail(new InvalidVisit('at least one visit is given'));
    if (this.#visits.length + input.visits.length > TRIP_LIMITS.visits) return Result.fail(new TooManyVisits());
    const added: TripVisit[] = [];
    for (const each of input.visits) {
      const visit = checkVisit(each);
      if (visit.isFailure()) return visit;
      if (visit.data.day < this.#from || visit.data.day > this.#to)
        return Result.fail(new VisitOutsideTrip(visit.data.day));
      added.push({ id: Id.generate().value, ...visit.data, addedBy: input.by });
    }
    this.#visits = sortVisits([...this.#visits, ...added]);
    const visitIds = added.map(v => v.id);
    this.record(VisitsAddedEvent.set({ tripId: this.id, by: input.by, at: input.at.toISOString(), visitIds }));
    return Result.ok(visitIds);
  }

  /**
   * Changes a visit: what is given replaces what it was; a null clears what is optional. Moved (its day or its hour changed), it
   * goes only to a moment still to come at the place: `at` is now, `offsetSeconds` the place's offset from UTC, as an outside
   * source gives it (0 when none does); a day gone there, or that day an hour past, is refused VisitInThePast.
   */
  changeVisit(input: {
    by: string;
    visitId: string;
    changes: Partial<VisitInput>;
    at: Date;
    offsetSeconds: number;
  }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    const current = this.#visits.find(v => v.id === input.visitId);
    if (!current) return Result.fail(new NotFoundException('Trips', 'Visit not found'));
    // When it can be done is its source's, kept as it was given: a change moves it within it, never changes it.
    const visit = checkVisit({
      ...current,
      ...input.changes,
      window: current.window ?? null,
      sourceId: current.sourceId ?? null,
    });
    if (visit.isFailure()) return visit;
    if (visit.data.day < this.#from || visit.data.day > this.#to)
      return Result.fail(new VisitOutsideTrip(visit.data.day));
    if (visit.data.day !== current.day || visit.data.time !== current.time) {
      const local = new Date(input.at.getTime() + input.offsetSeconds * 1000).toISOString();
      const [today, now] = [local.slice(0, 10), local.slice(11, 16)];
      if (visit.data.day < today || (visit.data.day === today && visit.data.time !== null && visit.data.time < now))
        return Result.fail(new VisitInThePast(visit.data.day, visit.data.time));
    }
    this.#visits = sortVisits(this.#visits.map(v => (v.id === input.visitId ? { ...v, ...visit.data } : v)));
    this.record(
      VisitChangedEvent.set({ tripId: this.id, by: input.by, at: input.at.toISOString(), visitId: input.visitId }),
    );
    return Result.ok(input.visitId);
  }

  /**
   * Marks a visit done, or not done again: any member, on any visit of the trip. Marked as it already is, it changes nothing and
   * records nothing. Answers the visit's id.
   */
  markVisitDone(input: { by: string; visitId: string; done: boolean; at: Date }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    const current = this.#visits.find(v => v.id === input.visitId);
    if (!current) return Result.fail(new NotFoundException('Trips', 'Visit not found'));
    if ((current.done ?? false) === input.done) return Result.ok(input.visitId);
    this.#visits = this.#visits.map(v => (v.id === input.visitId ? { ...v, done: input.done } : v));
    this.record(
      VisitMarkedDoneEvent.set({
        tripId: this.id,
        by: input.by,
        at: input.at.toISOString(),
        visitId: input.visitId,
        done: input.done,
      }),
    );
    return Result.ok(input.visitId);
  }

  /** Removes a visit. */
  removeVisit(input: { by: string; visitId: string; at: Date }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    if (!this.#visits.some(v => v.id === input.visitId))
      return Result.fail(new NotFoundException('Trips', 'Visit not found'));
    this.#visits = this.#visits.filter(v => v.id !== input.visitId);
    this.#fromAgendas = this.#fromAgendas.filter(o => o.visitId !== input.visitId);
    // The members' reminders of it go with it.
    this.#members = this.#members.map(m => {
      if (!m.reminders || !(input.visitId in m.reminders)) return m;
      return {
        ...m,
        reminders: withoutVisit(m.reminders, input.visitId),
        ...(m.remindersSent ? { remindersSent: withoutVisit(m.remindersSent, input.visitId) } : {}),
      };
    });
    this.record(
      VisitRemovedEvent.set({ tripId: this.id, by: input.by, at: input.at.toISOString(), visitId: input.visitId }),
    );
    return Result.ok(input.visitId);
  }

  /**
   * Takes an entry of a member's agenda as a visit (ADR 193), with the id it had there: on a day of the trip, 300 visits at most. The
   * trip remembers whose agenda it came from, and where it was found, to give it back.
   */
  takeFromAgenda(input: {
    by: string;
    visit: Omit<TripVisit, 'addedBy'>;
    source: EntrySource | null;
    at: Date;
  }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    if (this.#visits.some(v => v.id === input.visit.id)) return Result.ok(input.visit.id);
    if (this.#visits.length >= TRIP_LIMITS.visits) return Result.fail(new TooManyVisits());
    if (input.visit.day < this.#from || input.visit.day > this.#to)
      return Result.fail(new VisitOutsideTrip(input.visit.day));
    this.#visits = sortVisits([...this.#visits, { ...input.visit, addedBy: input.by }]);
    this.#fromAgendas = [...this.#fromAgendas, { visitId: input.visit.id, accountId: input.by, source: input.source }];
    this.record(
      VisitsAddedEvent.set({ tripId: this.id, by: input.by, at: input.at.toISOString(), visitIds: [input.visit.id] }),
    );
    return Result.ok(input.visit.id);
  }

  /**
   * Detaches a visit (ADR 193): it leaves the trip and is answered, with where it was found if it came from an agenda, for the
   * member who detaches it to keep in their own agenda. Any member detaches any visit.
   */
  detachVisit(input: {
    by: string;
    visitId: string;
    at: Date;
  }): IResult<{ visit: Omit<TripVisit, 'addedBy'>; source: EntrySource | null }> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    const found = this.#visits.find(v => v.id === input.visitId);
    if (!found) return Result.fail(new NotFoundException('Trips', 'Visit not found'));
    const origin = this.#fromAgendas.find(o => o.visitId === input.visitId);
    this.#visits = this.#visits.filter(v => v.id !== input.visitId);
    this.#fromAgendas = this.#fromAgendas.filter(o => o.visitId !== input.visitId);
    this.record(
      VisitDetachedEvent.set({ tripId: this.id, by: input.by, at: input.at.toISOString(), visitId: input.visitId }),
    );
    return Result.ok({ visit: withoutAuthor(found), source: origin?.source ?? null });
  }

  /** The visits that came from an agenda, each with the member who attached it and where it was found (ADR 193). */
  visitsFromAgendas(): { accountId: string; visit: Omit<TripVisit, 'addedBy'>; source: EntrySource | null }[] {
    return this.#fromAgendas.flatMap(origin => {
      const found = this.#visits.find(v => v.id === origin.visitId);
      if (!found) return [];
      return [{ accountId: origin.accountId, visit: withoutAuthor(found), source: origin.source }];
    });
  }

  /**
   * Proposes visits to the members, in one go, all or none (ADR 189): each for a stage of the trip, on one of its days (from its
   * arrival to its departure) or on none, to be chosen when it is kept, and with the reason it is proposed; 60 waiting at most. An
   * assistant proposing them for a member is named, so that the members know who proposed them.
   */
  suggestVisits(input: {
    by: string;
    assistant: string | null;
    suggestions: SuggestionInput[];
    at: Date;
  }): IResult<string[]> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    if (input.suggestions.length === 0) return Result.fail(new InvalidSuggestion('at least one visit is proposed'));
    if (this.#suggestions.length + input.suggestions.length > TRIP_LIMITS.suggestions)
      return Result.fail(new TooManySuggestions());
    const added: TripSuggestion[] = [];
    for (const each of input.suggestions) {
      const stage = this.#stage(each.stageId);
      if (stage.isFailure()) return stage;
      const reason = typeof each.reason === 'string' ? each.reason.trim() : '';
      if (reason.length < 1 || reason.length > 500)
        return Result.fail(new InvalidSuggestion('its reason is 1 to 500 characters'));
      const day = each.day ?? null;
      const visit = checkVisit({ ...each, day: day ?? stage.data.checkIn, reservation: null, reservationRef: null });
      if (visit.isFailure()) return visit;
      if (day !== null && (day < stage.data.checkIn || day > stage.data.checkOut))
        return Result.fail(new SuggestionOutsideStage(day));
      const { title, kind, time, duration, place, note, url, sourceId } = visit.data;
      added.push({
        id: Id.generate().value,
        stageId: stage.data.id,
        title,
        kind,
        day,
        time,
        duration,
        place,
        note,
        url,
        sourceId,
        reason,
        suggestedBy: input.by,
        assistant: input.assistant?.trim() ? input.assistant.trim().slice(0, 80) : null,
      });
    }
    this.#suggestions = [...this.#suggestions, ...added];
    const suggestionIds = added.map(s => s.id);
    this.record(
      VisitsSuggestedEvent.set({
        tripId: this.id,
        by: input.by,
        at: input.at.toISOString(),
        suggestionIds,
        assistant: added[0].assistant,
      }),
    );
    return Result.ok(suggestionIds);
  }

  /**
   * Keeps a visit proposed: it becomes a visit of the trip, on the day chosen or else its own, and is no longer proposed. A visit
   * proposed with no day needs one chosen; the day falls within the trip. Answers the visit's id.
   */
  keepSuggestion(input: { by: string; suggestionId: string; day?: string | null; at: Date }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    const suggestion = this.#suggestions.find(s => s.id === input.suggestionId);
    if (!suggestion) return Result.fail(new NotFoundException('Trips', 'Suggestion not found'));
    if (this.#visits.length + 1 > TRIP_LIMITS.visits) return Result.fail(new TooManyVisits());
    const day = input.day ?? suggestion.day;
    if (!day) return Result.fail(new InvalidVisit('a day is chosen for it'));
    const visit = checkVisit({ ...suggestion, day, reservation: null, reservationRef: null });
    if (visit.isFailure()) return visit;
    if (visit.data.day < this.#from || visit.data.day > this.#to)
      return Result.fail(new VisitOutsideTrip(visit.data.day));
    const kept: TripVisit = { id: Id.generate().value, ...visit.data, addedBy: input.by };
    this.#visits = sortVisits([...this.#visits, kept]);
    this.#suggestions = this.#suggestions.filter(s => s.id !== input.suggestionId);
    const at = input.at.toISOString();
    this.record(
      SuggestionKeptEvent.set({
        tripId: this.id,
        by: input.by,
        at,
        suggestionId: input.suggestionId,
        visitId: kept.id,
      }),
    );
    this.record(VisitsAddedEvent.set({ tripId: this.id, by: input.by, at, visitIds: [kept.id] }));
    return Result.ok(kept.id);
  }

  /** Passes a visit proposed: it is no longer proposed, and nothing else changes. */
  passSuggestion(input: { by: string; suggestionId: string; at: Date }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    if (!this.#suggestions.some(s => s.id === input.suggestionId))
      return Result.fail(new NotFoundException('Trips', 'Suggestion not found'));
    this.#suggestions = this.#suggestions.filter(s => s.id !== input.suggestionId);
    this.record(
      SuggestionPassedEvent.set({
        tripId: this.id,
        by: input.by,
        at: input.at.toISOString(),
        suggestionId: input.suggestionId,
      }),
    );
    return Result.ok(input.suggestionId);
  }

  /**
   * A member passes a proposal of a stage, an event or a place to visit named by its source's id (the storm fresh-proposals): it is
   * not proposed to them again on that stage, for the rest of the trip; the other members still see it. Passing it again changes
   * nothing. The trip keeps its last 1000 passes. Refused NotATripMember, a stage not found, or InvalidProposal.
   */
  passProposal(input: { by: string; stageId: string; proposalId: string; at: Date }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    const stage = this.#stage(input.stageId);
    if (stage.isFailure()) return stage;
    const id = checkProposalId(input.proposalId);
    if (id.isFailure()) return id;
    const again = this.#passed.some(
      p => p.accountId === input.by && p.stageId === input.stageId && p.proposalId === id.data,
    );
    if (again) return Result.ok(id.data);
    const at = input.at.toISOString();
    this.#passed = [...this.#passed, { accountId: input.by, stageId: input.stageId, proposalId: id.data, at }].slice(
      -TRIP_LIMITS.passed,
    );
    this.record(
      ProposalPassedEvent.set({ tripId: this.id, by: input.by, at, stageId: input.stageId, proposalId: id.data }),
    );
    return Result.ok(id.data);
  }

  /** An account joins by the invitation: 20 members at most; a member who joins again changes nothing. */
  join(input: { accountId: string; invitation: string; calendarSecret: string; at: Date }): IResult<string> {
    if (this.#deleted || input.invitation !== this.#invitation) {
      return Result.fail(new NotFoundException('Trips', 'No trip has this invitation'));
    }
    if (this.isMember(input.accountId)) return Result.ok(this.id);
    if (this.#members.length >= TRIP_LIMITS.members) return Result.fail(new TripFull());
    const at = input.at.toISOString();
    this.#members = [
      ...this.#members,
      { accountId: input.accountId, joinedAt: at, calendarSecret: input.calendarSecret },
    ];
    this.record(MemberJoinedEvent.set({ tripId: this.id, accountId: input.accountId, at }));
    return Result.ok(this.id);
  }

  /** A member leaves; the owner deletes the trip instead. What they added stays; their own review of it goes with them. */
  leave(input: { by: string; at: Date }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    if (input.by === this.#ownerId) return Result.fail(new OwnerCannotLeave());
    this.#members = this.#members.filter(m => m.accountId !== input.by);
    this.record(MemberLeftEvent.set({ tripId: this.id, accountId: input.by, at: input.at.toISOString() }));
    return Result.ok(this.id);
  }

  /** The owner removes a member; their calendar link answers no more, and their review of the trip goes with them. */
  removeMember(input: { by: string; accountId: string; at: Date }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    if (input.by !== this.#ownerId) return Result.fail(new NotTheTripOwner());
    if (input.accountId === this.#ownerId) return Result.fail(new OwnerCannotLeave());
    if (!this.isMember(input.accountId)) return Result.fail(new NotFoundException('Trips', 'Member not found'));
    this.#members = this.#members.filter(m => m.accountId !== input.accountId);
    this.record(
      TripMemberRemovedEvent.set({
        tripId: this.id,
        by: input.by,
        at: input.at.toISOString(),
        accountId: input.accountId,
      }),
    );
    return Result.ok(this.id);
  }

  /** The owner renews the invitation: the old link answers no more. Answers the new one. */
  renewInvitation(input: { by: string; invitation: string; at: Date }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    if (input.by !== this.#ownerId) return Result.fail(new NotTheTripOwner());
    this.#invitation = input.invitation;
    this.record(InvitationRenewedEvent.set({ tripId: this.id, by: input.by, at: input.at.toISOString() }));
    return Result.ok(input.invitation);
  }

  /**
   * A member invites a companion by email (ADR 237): the address is the value object's, checked by the caller. A full trip invites
   * nobody (TripFull), and a trip sends ten invitations a day at most, the day of `at` (TooManyInvitations). The trip keeps when it
   * sent its last ten, never the address, and records the invitation with its own id for Trips to announce; inviting the same
   * address again sends again. Answers the invitation's id.
   */
  inviteCompanion(input: { by: string; email: string; at: Date }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    if (this.#members.length >= TRIP_LIMITS.members) return Result.fail(new TripFull());
    const at = input.at.toISOString();
    const today = at.slice(0, 10);
    if (this.#invitationsSent.filter(sent => sent.slice(0, 10) === today).length >= TRIP_LIMITS.invitationsPerDay) {
      return Result.fail(new TooManyInvitations());
    }
    const id = Id.generate().value;
    this.#invitationsSent = [...this.#invitationsSent, at].slice(-TRIP_LIMITS.invitationsPerDay);
    this.record(
      CompanionInvitedEvent.set({
        tripId: this.id,
        by: input.by,
        at,
        id,
        email: input.email,
        tripName: this.#name,
        invitation: this.#invitation,
      }),
    );
    return Result.ok(id);
  }

  /**
   * A member says how they come to the trip and leave it, each part their own: where they set out from to reach the first stage and
   * where they go after the last, how they travel each way and at what time they set off. A part given replaces theirs, null forgets
   * it, left out keeps it. Refused InvalidJourneyEnd (a place unnamed, a mode not among JOURNEY_MODES, a time not HH:MM),
   * NotATripMember.
   */
  setJourneyEnds(input: JourneyEndsInput & { by: string; at: Date }): IResult<JourneyEnds> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    const m = member.data;
    const refuse = (reason: string): IResult<never> => Result.fail(new InvalidJourneyEnd(reason));
    const placeOf = (given: PlaceInput | null | undefined, kept: TripPlace | null): IResult<TripPlace | null> =>
      given === undefined
        ? Result.ok(kept)
        : given === null
          ? Result.ok(null)
          : checkPlace(given, r => new InvalidJourneyEnd(r));
    const modeOf = (given: string | null | undefined, kept: JourneyMode | null): IResult<JourneyMode | null> =>
      given === undefined
        ? Result.ok(kept)
        : given === null
          ? Result.ok(null)
          : (JOURNEY_MODES as readonly string[]).includes(given)
            ? Result.ok(given as JourneyMode)
            : refuse(`a way to travel is one of ${JOURNEY_MODES.join(', ')}`);
    const timeOf = (given: string | null | undefined, kept: string | null): IResult<string | null> =>
      given === undefined
        ? Result.ok(kept)
        : given === null
          ? Result.ok(null)
          : isTimeOfDay(given)
            ? Result.ok(given)
            : refuse('a time to set off is HH:MM');
    const parts = [
      placeOf(input.startPlace, m.startPlace ?? null),
      modeOf(input.startMode, m.startMode ?? null),
      timeOf(input.startTime, m.startTime ?? null),
      placeOf(input.endPlace, m.endPlace ?? null),
      modeOf(input.endMode, m.endMode ?? null),
      timeOf(input.endTime, m.endTime ?? null),
    ] as const;
    const failed = parts.find(part => part.isFailure());
    if (failed) return Result.fail(failed.error!);
    const ends: JourneyEnds = {
      startPlace: parts[0].data as TripPlace | null,
      startMode: parts[1].data as JourneyMode | null,
      startTime: parts[2].data as string | null,
      endPlace: parts[3].data as TripPlace | null,
      endMode: parts[4].data as JourneyMode | null,
      endTime: parts[5].data as string | null,
    };
    this.#members = this.#members.map(each => (each.accountId === input.by ? { ...each, ...ends } : each));
    this.record(
      JourneyEndsSetEvent.set({
        tripId: this.id,
        by: input.by,
        at: input.at.toISOString(),
        startPlace: ends.startPlace?.name ?? null,
        endPlace: ends.endPlace?.name ?? null,
      }),
    );
    return Result.ok(ends);
  }

  /**
   * A member's own reminder before a visit (the storm visit-reminders): 15, 30 or 60 minutes before its time, or null for none; their
   * calendar of the trip warns them then. Kept while the visit moves; a visit with no time keeps it and warns once it has one. Set as
   * it already is, it changes nothing and records nothing. Refused InvalidReminder, NotATripMember; an unknown visit, not found.
   */
  remindVisit(input: { by: string; visitId: string; minutes: number | null; at: Date }): IResult<number | null> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    if (!this.#visits.some(v => v.id === input.visitId))
      return Result.fail(new NotFoundException('Trips', 'Visit not found'));
    if (input.minutes !== null && !(REMINDER_MINUTES as readonly number[]).includes(input.minutes))
      return Result.fail(new InvalidReminder(input.minutes));
    const current = member.data.reminders?.[input.visitId] ?? null;
    if (current === input.minutes) return Result.ok(current);
    this.#members = this.#members.map(m => {
      if (m.accountId !== input.by) return m;
      const others = withoutVisit(m.reminders ?? {}, input.visitId);
      return { ...m, reminders: input.minutes === null ? others : { ...others, [input.visitId]: input.minutes } };
    });
    this.record(
      VisitReminderSetEvent.set({
        tripId: this.id,
        by: input.by,
        at: input.at.toISOString(),
        visitId: input.visitId,
        minutes: input.minutes,
      }),
    );
    return Result.ok(input.minutes);
  }

  /**
   * The reminders still to be told on the members' devices (the storm visit-reminder-push): each member's reminder before a visit at
   * a time, which has not rung for that day, that hour and that delay yet.
   */
  #pendingReminders(): { member: TripMember; visit: TripVisit & { time: string }; minutes: number; ring: string }[] {
    return this.#members.flatMap(member =>
      Object.entries(member.reminders ?? {}).flatMap(([visitId, minutes]) => {
        const visit = this.#visits.find(v => v.id === visitId);
        if (!visit?.time) return [];
        const ring = ringOf({ day: visit.day, time: visit.time }, minutes);
        if (member.remindersSent?.[visitId] === ring) return [];
        return [{ member, visit: { ...visit, time: visit.time }, minutes, ring }];
      }),
    );
  }

  /**
   * The earliest day a reminder still to be told falls on, or null: the sweep reads only the trips whose next reminder is by
   * tomorrow, wide enough for every time zone.
   */
  get nextReminderDay(): string | null {
    const days = this.#pendingReminders().map(p => p.visit.day);
    return days.length ? days.reduce((a, b) => (b < a ? b : a)) : null;
  }

  /**
   * Where the visits with a reminder still to be told are, to read their time zone: the visit's place, or else the stage slept at
   * that night, or else the trip's first stage with a point; none when nothing in the trip says where.
   */
  reminderPlaces(): { visitId: string; lat: number; lng: number }[] {
    const pointOf = (p: TripPlace | null | undefined) => (p && p.lat !== null && p.lng !== null ? p : null);
    const seen = new Set<string>();
    return this.#pendingReminders().flatMap(({ visit }) => {
      if (seen.has(visit.id)) return [];
      seen.add(visit.id);
      const night = this.#stages.find(st => st.checkIn <= visit.day && visit.day < st.checkOut);
      const point =
        pointOf(visit.place) ?? pointOf(night?.place) ?? pointOf(this.#stages.find(st => pointOf(st.place))?.place);
      return point ? [{ visitId: visit.id, lat: point.lat!, lng: point.lng! }] : [];
    });
  }

  /**
   * Tells the reminders whose time has come (the storm visit-reminder-push): each member's reminder whose delay before its visit's
   * hour has begun records VisitReminderDue, once for that day, that hour and that delay. A reminder whose visit has already begun is
   * not told: it is settled, without a fact. A visit's hour is read in its zone, as located by the server, or else Akoste's. Answers
   * how many reminders were told or settled: none, and there is nothing to save.
   */
  dueReminders(input: { at: Date; zones: Record<string, string> }): number {
    const now = input.at.getTime();
    const settled: { accountId: string; visitId: string; ring: string }[] = [];
    for (const { member, visit, minutes, ring } of this.#pendingReminders()) {
      const starts = instantOf(visit.day, visit.time, input.zones[visit.id] ?? DEFAULT_REMINDER_ZONE).getTime();
      if (now < starts - minutes * 60_000) continue;
      settled.push({ accountId: member.accountId, visitId: visit.id, ring });
      if (now >= starts) continue;
      this.record(
        VisitReminderDueEvent.set({
          id: Id.generate().value,
          tripId: this.id,
          accountId: member.accountId,
          visitId: visit.id,
          title: visit.title,
          place: visit.place?.name ?? null,
          day: visit.day,
          time: visit.time.slice(0, 5),
          minutes,
          at: input.at.toISOString(),
        }),
      );
    }
    if (!settled.length) return 0;
    this.#members = this.#members.map(m => {
      const mine = settled.filter(s => s.accountId === m.accountId);
      if (!mine.length) return m;
      const sent = { ...(m.remindersSent ?? {}) };
      for (const s of mine) sent[s.visitId] = s.ring;
      return { ...m, remindersSent: sent };
    });
    return settled.length;
  }

  /** A member renews their own calendar link: the old one answers no more. Answers the new one. */
  renewCalendarLink(input: { by: string; calendarSecret: string; at: Date }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    this.#members = this.#members.map(m =>
      m.accountId === input.by ? { ...m, calendarSecret: input.calendarSecret } : m,
    );
    this.record(TripCalendarLinkRenewedEvent.set({ tripId: this.id, by: input.by, at: input.at.toISOString() }));
    return Result.ok(input.calendarSecret);
  }

  /**
   * A member reviews the trip (the storm trip-review): 1 to 5 whole stars and a comment, trimmed, of at most 2000 characters, none when
   * it is empty; from the trip's last day on, by the day of `at`. Said again, it replaces their review, and is recorded again. Refused
   * NotATripMember, TripNotOverYet, InvalidTripRating, TripCommentTooLong. Answers the review as it is kept.
   */
  review(input: { by: string; rating: number; comment: string | null; at: Date }): IResult<TripReview> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    const over = this.#over(input.at);
    if (over.isFailure()) return over;
    if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
      return Result.fail(new InvalidTripRating());
    }
    const comment = (input.comment ?? '').trim();
    if ([...comment].length > TRIP_COMMENT_MAX) return Result.fail(new TripCommentTooLong([...comment].length));
    const at = input.at.toISOString();
    const review: TripReview = { rating: input.rating, comment: comment || null, at };
    this.#members = this.#members.map(m => (m.accountId === input.by ? { ...m, review } : m));
    this.record(
      TripReviewedEvent.set({ tripId: this.id, by: input.by, at, rating: review.rating, commented: !!review.comment }),
    );
    return Result.ok(review);
  }

  /**
   * A member shares the trip by a public link (the storm trip-review), from its last day on: it keeps `key`, drawn by the caller, and
   * whoever holds it reads the trip without signing in. A trip already shared keeps its key, records nothing, and answers it. Refused
   * NotATripMember, TripNotOverYet.
   */
  shareByLink(input: { by: string; key: string; at: Date }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    if (this.#shareKey) return Result.ok(this.#shareKey);
    const over = this.#over(input.at);
    if (over.isFailure()) return over;
    this.#shareKey = input.key;
    this.record(TripSharedEvent.set({ tripId: this.id, by: input.by, at: input.at.toISOString() }));
    return Result.ok(input.key);
  }

  /** A member stops sharing the trip: its key is dropped, and its public link answers no more. Not shared, it records nothing. */
  unshareLink(input: { by: string; at: Date }): IResult<string> {
    const member = this.#member(input.by);
    if (member.isFailure()) return member;
    if (!this.#shareKey) return Result.ok(this.id);
    this.#shareKey = null;
    this.record(TripUnsharedEvent.set({ tripId: this.id, by: input.by, at: input.at.toISOString() }));
    return Result.ok(this.id);
  }

  toSnapshot(): TripSnapshot {
    return {
      id: this.id,
      version: this.version,
      name: this.#name,
      ownerId: this.#ownerId,
      from: this.#from,
      to: this.#to,
      invitation: this.#invitation,
      members: this.#members,
      stages: this.#stages,
      visits: this.#visits,
      suggestions: this.#suggestions,
      fromAgendas: this.#fromAgendas,
      passed: this.#passed,
      invitationsSent: this.#invitationsSent,
      shareKey: this.#shareKey,
      deleted: this.#deleted,
      createdAt: this.#createdAt,
    };
  }

  #member(accountId: string): IResult<TripMember> {
    const member = this.#deleted ? undefined : this.#members.find(m => m.accountId === accountId);
    return member ? Result.ok(member) : Result.fail(new NotATripMember());
  }

  /** Whether the trip's last day has come, by Akoste's day of `at`. */
  #over(at: Date): IResult<undefined> {
    return at.toISOString().slice(0, 10) < this.#to ? Result.fail(new TripNotOverYet(this.#to)) : Result.ok(undefined);
  }

  #stage(stageId: string): IResult<TripStage> {
    const stage = this.#stages.find(s => s.id === stageId);
    return stage ? Result.ok(stage) : Result.fail(new NotFoundException('Trips', 'Stage not found'));
  }

  #fits(checkIn: string, checkOut: string, except: string | null): IResult<undefined> {
    if (checkIn < this.#from || checkOut > this.#to) return Result.fail(new StageOutsideTrip(checkIn, checkOut));
    const other = this.#stages.find(s => s.id !== except && s.checkIn < checkOut && checkIn < s.checkOut);
    if (other) return Result.fail(new StagesOverlap(checkIn, checkOut));
    return Result.ok(undefined);
  }

  #attached(stageId: string, bookingId: string): TripStage[] {
    return this.#stages.map(s =>
      s.id === stageId ? { ...s, bookingId, bookingCancelled: false, bookedElsewhere: null } : s,
    );
  }
}

/** A visit as an agenda keeps it: who added it is the agenda's owner. */
function withoutAuthor(v: TripVisit): Omit<TripVisit, 'addedBy'> {
  return {
    id: v.id,
    title: v.title,
    kind: v.kind,
    day: v.day,
    time: v.time,
    duration: v.duration,
    place: v.place,
    note: v.note,
    url: v.url,
    reservation: v.reservation,
    reservationRef: v.reservationRef,
    window: v.window ?? null,
    sourceId: v.sourceId ?? null,
  };
}

function sortStages(stages: TripStage[]): TripStage[] {
  return [...stages].sort((a, b) => (a.checkIn < b.checkIn ? -1 : a.checkIn > b.checkIn ? 1 : 0));
}

function sortVisits(visits: TripVisit[]): TripVisit[] {
  const key = (v: TripVisit) => `${v.day} ${v.time ?? '99:99'}`;
  return [...visits].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

function overlapOf(stages: TripStage[]): TripStage | null {
  const sorted = sortStages(stages);
  for (let i = 1; i < sorted.length; i++) if (sorted[i].checkIn < sorted[i - 1].checkOut) return sorted[i];
  return null;
}
