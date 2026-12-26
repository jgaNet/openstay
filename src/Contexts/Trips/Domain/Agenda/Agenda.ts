import { AggregateRoot, Id, IResult, NotFoundException, Result } from '@Architecture/Domain';

import { EntrySource, TripVisit, VisitInput } from '@Contexts/Trips/Domain/Trip/DTOs';
import { InvalidVisit } from '@Contexts/Trips/Domain/Trip/TripExceptions';
import { checkProposalId, checkVisit } from '@Contexts/Trips/Domain/Trip/TripRules';

import { AGENDA_LIMITS, AgendaEntry, AgendaEntryInput, AgendaSnapshot, EntrySourceInput, PassedActivity } from './DTOs';
import {
  ActivityPassedEvent,
  AgendaCalendarLinkRenewedEvent,
  AgendaEntryAddedEvent,
  AgendaEntryAttachedEvent,
  AgendaEntryChangedEvent,
  AgendaEntryRemovedEvent,
  AgendaEntryReturnedEvent,
  AgendaOpenedEvent,
} from './AgendaEvents';
import { DuplicateAgendaEntry, TooManyAgendaEntries } from './AgendaExceptions';

/**
 * A person's own agenda (ADR 193): the things to do they keep without a trip, one agenda per account, opened with the first thing
 * kept in it. It is the consistency boundary of its entries: each is a valid visit, kept once (the same source's id on the same day,
 * or the same title the same day at the same time, is refused), 500 at most. Two entries at the same time are not refused. An entry
 * leaves for a trip, where it becomes a visit with the same id, and comes back with it. Its id and its entries' ids are born here.
 */
export class Agenda extends AggregateRoot {
  readonly #ownerId: string;
  #calendarSecret: string;
  #entries: AgendaEntry[];
  #passed: PassedActivity[];
  readonly #createdAt: string;

  private constructor(id: Id, version: number, s: Omit<AgendaSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.#ownerId = s.ownerId;
    this.#calendarSecret = s.calendarSecret;
    this.#entries = s.entries;
    this.#passed = s.passed ?? [];
    this.#createdAt = s.createdAt;
  }

  /** Opens an account's agenda, empty, with the secret of its calendar link. Never a trip. */
  static open(input: { ownerId: string; calendarSecret: string; at: Date }): IResult<Agenda> {
    if (!input.ownerId) return Result.fail(new NotFoundException('Trips', 'Account not found'));
    const at = input.at.toISOString();
    const agenda = new Agenda(Id.generate(), 0, {
      ownerId: input.ownerId,
      calendarSecret: input.calendarSecret,
      entries: [],
      passed: [],
      createdAt: at,
    });
    agenda.record(AgendaOpenedEvent.set({ agendaId: agenda.id, ownerId: input.ownerId, at }));
    return Result.ok(agenda);
  }

  /** Rebuilds an agenda from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: AgendaSnapshot): Agenda {
    const { id, version, ...rest } = snapshot;
    if (!rest.ownerId || !Array.isArray(rest.entries)) throw new Error(`Corrupted agenda ${id}`);
    return new Agenda(new Id(id), version, rest);
  }

  get id(): string {
    return this._id.value;
  }

  get ownerId(): string {
    return this.#ownerId;
  }

  /**
   * Passes a thing to do found in a search, named by its source's id (the storm fresh-proposals): the owner's searches no longer
   * propose it. Passing it again changes nothing. The agenda keeps its last 1000 passes. Refused InvalidProposal.
   */
  pass(input: { activityId: string; at: Date }): IResult<string> {
    const id = checkProposalId(input.activityId);
    if (id.isFailure()) return id;
    if (this.#passed.some(p => p.activityId === id.data)) return Result.ok(id.data);
    const at = input.at.toISOString();
    this.#passed = [...this.#passed, { activityId: id.data, at }].slice(-AGENDA_LIMITS.passed);
    this.record(ActivityPassedEvent.set({ agendaId: this.id, ownerId: this.#ownerId, at, activityId: id.data }));
    return Result.ok(id.data);
  }

  /** Keeps something to do. Answers its id. */
  keep(input: { entry: AgendaEntryInput; at: Date }): IResult<string> {
    if (this.#entries.length >= AGENDA_LIMITS.entries) return Result.fail(new TooManyAgendaEntries());
    const visit = checkVisit(input.entry);
    if (visit.isFailure()) return visit;
    const source = checkSource(input.entry.source);
    if (source.isFailure()) return source;
    const twin = this.#twinOf({ ...visit.data, source: source.data });
    if (twin) return Result.fail(new DuplicateAgendaEntry(twin.id));
    const at = input.at.toISOString();
    const entry: AgendaEntry = { id: Id.generate().value, ...visit.data, source: source.data, addedAt: at };
    this.#entries = sortEntries([...this.#entries, entry]);
    this.record(
      AgendaEntryAddedEvent.set({ agendaId: this.id, ownerId: this.#ownerId, at, entryId: entry.id, day: entry.day }),
    );
    return Result.ok(entry.id);
  }

  /** Changes an entry: what is given replaces what it was; a null clears what is optional. Where it was found stays. */
  changeEntry(input: { entryId: string; changes: Partial<VisitInput>; at: Date }): IResult<string> {
    const current = this.#entries.find(e => e.id === input.entryId);
    if (!current) return Result.fail(entryNotFound());
    // When it can be done is its source's, kept as it was given: a change moves it within it, never changes it.
    const visit = checkVisit({ ...current, ...input.changes, window: current.window ?? null });
    if (visit.isFailure()) return visit;
    const twin = this.#twinOf({ ...visit.data, source: current.source }, current.id);
    if (twin) return Result.fail(new DuplicateAgendaEntry(twin.id));
    this.#entries = sortEntries(this.#entries.map(e => (e.id === current.id ? { ...e, ...visit.data } : e)));
    this.record(
      AgendaEntryChangedEvent.set({
        agendaId: this.id,
        ownerId: this.#ownerId,
        at: input.at.toISOString(),
        entryId: current.id,
        day: visit.data.day,
      }),
    );
    return Result.ok(current.id);
  }

  /** Removes an entry. */
  removeEntry(input: { entryId: string; at: Date }): IResult<string> {
    if (!this.#entries.some(e => e.id === input.entryId)) return Result.fail(entryNotFound());
    this.#entries = this.#entries.filter(e => e.id !== input.entryId);
    this.record(
      AgendaEntryRemovedEvent.set({
        agendaId: this.id,
        ownerId: this.#ownerId,
        at: input.at.toISOString(),
        entryId: input.entryId,
      }),
    );
    return Result.ok(input.entryId);
  }

  /** Hands an entry over to a trip (ADR 193): it leaves the agenda and is answered, for the trip to keep as a visit with the same id. */
  handOver(input: { entryId: string; tripId: string; at: Date }): IResult<AgendaEntry> {
    const entry = this.#entries.find(e => e.id === input.entryId);
    if (!entry) return Result.fail(entryNotFound());
    this.#entries = this.#entries.filter(e => e.id !== input.entryId);
    this.record(
      AgendaEntryAttachedEvent.set({
        agendaId: this.id,
        ownerId: this.#ownerId,
        at: input.at.toISOString(),
        entryId: entry.id,
        tripId: input.tripId,
      }),
    );
    return Result.ok(entry);
  }

  /**
   * Takes back a visit from a trip (ADR 193), with the same id: detached by the owner, or its trip deleted. One already there is
   * not taken twice (answers false); a full agenda refuses it.
   */
  takeBack(input: {
    visit: Omit<TripVisit, 'addedBy'>;
    source: EntrySource | null;
    tripId: string;
    at: Date;
  }): IResult<boolean> {
    if (this.#entries.some(e => e.id === input.visit.id)) return Result.ok(false);
    if (this.#entries.length >= AGENDA_LIMITS.entries) return Result.fail(new TooManyAgendaEntries());
    const at = input.at.toISOString();
    this.#entries = sortEntries([...this.#entries, { ...input.visit, source: input.source, addedAt: at }]);
    this.record(
      AgendaEntryReturnedEvent.set({
        agendaId: this.id,
        ownerId: this.#ownerId,
        at,
        entryId: input.visit.id,
        tripId: input.tripId,
      }),
    );
    return Result.ok(true);
  }

  /** Renews the calendar link: the old secret reads nothing from then on. */
  renewLink(input: { calendarSecret: string; at: Date }): IResult<string> {
    this.#calendarSecret = input.calendarSecret;
    this.record(
      AgendaCalendarLinkRenewedEvent.set({ agendaId: this.id, ownerId: this.#ownerId, at: input.at.toISOString() }),
    );
    return Result.ok(input.calendarSecret);
  }

  toSnapshot(): AgendaSnapshot {
    return {
      id: this.id,
      version: this.version,
      ownerId: this.#ownerId,
      calendarSecret: this.#calendarSecret,
      entries: this.#entries,
      passed: this.#passed,
      createdAt: this.#createdAt,
    };
  }

  /** The entry this one would repeat: the same source's id on the same day, or the same title the same day at the same time. */
  #twinOf(
    candidate: Pick<AgendaEntry, 'title' | 'day' | 'time' | 'source'>,
    except: string | null = null,
  ): AgendaEntry | undefined {
    const title = candidate.title.trim().toLowerCase();
    return this.#entries.find(
      e =>
        e.id !== except &&
        e.day === candidate.day &&
        ((candidate.source?.externalId &&
          e.source?.provider === candidate.source.provider &&
          e.source.externalId === candidate.source.externalId) ||
          (e.title.trim().toLowerCase() === title && e.time === candidate.time)),
    );
  }
}

const entryNotFound = () => new NotFoundException('Trips', 'Agenda entry not found');

/** Where an entry was found: a provider of 1 to 40 characters and an id there of at most 200, both optional together. */
function checkSource(input: EntrySourceInput | null | undefined): IResult<EntrySource | null> {
  if (!input) return Result.ok(null);
  const provider = typeof input.provider === 'string' ? input.provider.trim() : '';
  if (provider.length < 1 || provider.length > 40) {
    return Result.fail(new InvalidVisit('its source is named in 1 to 40 characters'));
  }
  const externalId = typeof input.externalId === 'string' && input.externalId.trim() ? input.externalId.trim() : null;
  if (externalId !== null && externalId.length > 200) {
    return Result.fail(new InvalidVisit("its source's id is at most 200 characters"));
  }
  return Result.ok({ provider, externalId });
}

function sortEntries(entries: AgendaEntry[]): AgendaEntry[] {
  const key = (e: AgendaEntry) => `${e.day} ${e.time ?? '99:99'}`;
  return [...entries].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

/** An entry as a trip keeps it as a visit, and where it was found (ADR 193). */
export function visitOfEntry(entry: AgendaEntry): { visit: Omit<TripVisit, 'addedBy'>; source: EntrySource | null } {
  return {
    visit: {
      id: entry.id,
      title: entry.title,
      kind: entry.kind,
      day: entry.day,
      time: entry.time,
      duration: entry.duration,
      place: entry.place,
      note: entry.note,
      url: entry.url,
      reservation: entry.reservation,
      reservationRef: entry.reservationRef,
      window: entry.window ?? null,
    },
    source: entry.source,
  };
}
