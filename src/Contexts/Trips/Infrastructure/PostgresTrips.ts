import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import {
  AgendaOrigin,
  PassedProposal,
  TripMember,
  TripSnapshot,
  TripStage,
  TripSuggestion,
  TripVisit,
} from '@Contexts/Trips/Domain/Trip/DTOs';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { Trip } from '@Contexts/Trips/Domain/Trip/Trip';

import { TRIPS_NEXT_REMINDER_DAY, TRIPS_SCHEMA } from './TripsSchema';

/** One trip row, as the database keeps it. */
export type TripRow = {
  id: string;
  name: string;
  owner_id: string;
  from_day: string;
  to_day: string;
  invitation: string;
  members: TripMember[];
  /** Kept as saved: a stage saved before stages could be booked elsewhere says nothing of it. */
  stages: (Omit<TripStage, 'bookedElsewhere' | 'guide'> & {
    bookedElsewhere?: TripStage['bookedElsewhere'];
    guide?: TripStage['guide'];
  })[];
  /** Kept as saved: a visit saved before visits had a kind, or a reservation, has none. */
  visits: (Omit<TripVisit, 'kind' | 'reservation' | 'reservationRef'> & {
    kind?: TripVisit['kind'];
    reservation?: TripVisit['reservation'];
    reservationRef?: string | null;
  })[];
  /** The visits proposed and not yet kept or passed (ADR 189); none in a row saved before visits could be proposed. */
  suggestions?: TripSuggestion[] | null;
  /** The visits that came from an agenda (ADR 193); none in a row saved before agendas. */
  from_agendas?: AgendaOrigin[] | null;
  /** The proposals its members passed; none in a row saved before a pass was kept. */
  passed?: PassedProposal[] | null;
  /** When its last invitations by email were sent (ADR 237); none in a row saved before they were kept. */
  invitations_sent?: string[] | null;
  /** The key of its public link while it is shared (the storm trip-review); none in a row saved before it could be. */
  share_key?: string | null;
  deleted: boolean;
  created_at: string;
  version: number;
};

/**
 * The visits a row keeps; one kept before visits had a kind is `other`, before they had a reservation `none`, before they kept when
 * they can be done, no days and hours (the storm fresh-proposals), before they could be marked done, not done.
 */
export function visitsOf(row: Pick<TripRow, 'visits'>): TripVisit[] {
  return row.visits.map(visit => ({
    ...visit,
    kind: visit.kind ?? 'other',
    reservation: visit.reservation ?? 'none',
    reservationRef: visit.reservationRef ?? null,
    window: visit.window ?? null,
    done: visit.done ?? false,
    sourceId: visit.sourceId ?? null,
  }));
}

/** The stages a row keeps; one kept before stages could be booked elsewhere is not. */
export function stagesOf(row: Pick<TripRow, 'stages'>): TripStage[] {
  return row.stages.map(stage => ({
    ...stage,
    bookedElsewhere: stage.bookedElsewhere ?? null,
    guide: stage.guide ?? null,
  }));
}

/** A row as the trip it was saved as, with its version. */
export function tripSnapshotOf(row: TripRow): TripSnapshot {
  return {
    id: row.id,
    version: row.version,
    name: row.name,
    ownerId: row.owner_id,
    from: row.from_day,
    to: row.to_day,
    invitation: row.invitation,
    members: row.members,
    stages: stagesOf(row),
    visits: visitsOf(row),
    suggestions: row.suggestions ?? [],
    fromAgendas: row.from_agendas ?? [],
    passed: row.passed ?? [],
    invitationsSent: row.invitations_sent ?? [],
    shareKey: row.share_key ?? null,
    deleted: row.deleted,
    createdAt: row.created_at,
  };
}

/** The trips in the database, read as the aggregates they make and saved at the version they were read at. */
export class PostgresTrips implements ITripRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('trips', TRIPS_SCHEMA);
    database.migration(TRIPS_NEXT_REMINDER_DAY[0], 'trips', TRIPS_NEXT_REMINDER_DAY[1]);
  }

  async findById(id: string): Promise<Trip | null> {
    const row = await this.database.get<TripRow>('SELECT * FROM trips WHERE id = ?', id);
    return row ? Trip.fromSnapshot(tripSnapshotOf(row)) : null;
  }

  async findByInvitation(invitation: string): Promise<Trip | null> {
    const row = await this.database.get<TripRow>('SELECT * FROM trips WHERE invitation = ?', invitation);
    return row ? Trip.fromSnapshot(tripSnapshotOf(row)) : null;
  }

  async findByBooking(bookingId: string): Promise<Trip[]> {
    const rows = await this.database.all<TripRow>(
      'SELECT * FROM trips WHERE NOT deleted AND stages @> ?::jsonb ORDER BY created_at, seq',
      JSON.stringify([{ bookingId }]),
    );
    return rows.map(row => Trip.fromSnapshot(tripSnapshotOf(row)));
  }

  async findByMember(accountId: string): Promise<Trip[]> {
    const rows = await this.database.all<TripRow>(
      'SELECT * FROM trips WHERE NOT deleted AND members @> ?::jsonb ORDER BY created_at, seq',
      JSON.stringify([{ accountId }]),
    );
    return rows.map(row => Trip.fromSnapshot(tripSnapshotOf(row)));
  }

  async findWithRemindersBy(day: string, limit: number): Promise<Trip[]> {
    const rows = await this.database.all<TripRow>(
      `SELECT * FROM trips WHERE NOT deleted AND next_reminder_day <= ?
        ORDER BY next_reminder_day COLLATE "C" ASC, seq ASC LIMIT ?`,
      day,
      limit,
    );
    return rows.map(row => Trip.fromSnapshot(tripSnapshotOf(row)));
  }

  async save(trip: Trip): Promise<IResult<undefined>> {
    const s = trip.toSnapshot();
    const members = JSON.stringify(s.members);
    const stages = JSON.stringify(s.stages);
    const visits = JSON.stringify(s.visits);
    const suggestions = JSON.stringify(s.suggestions);
    const fromAgendas = JSON.stringify(s.fromAgendas ?? []);
    const passed = JSON.stringify(s.passed ?? []);
    const invitationsSent = JSON.stringify(s.invitationsSent ?? []);
    // The day of its next reminder still to be told, kept beside the trip so that the sweep reads only the trips it may be due in.
    const nextReminderDay = s.deleted ? null : trip.nextReminderDay;
    const changes =
      s.version === 0
        ? await this.database.run(
            `INSERT INTO trips (id, name, owner_id, from_day, to_day, invitation, members, stages, visits, suggestions, from_agendas, passed, invitations_sent, next_reminder_day, share_key, deleted, created_at, version)
             VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?::jsonb, ?::jsonb, ?::jsonb, ?::jsonb, ?::jsonb, ?, ?, ?, ?, 1)`,
            s.id,
            s.name,
            s.ownerId,
            s.from,
            s.to,
            s.invitation,
            members,
            stages,
            visits,
            suggestions,
            fromAgendas,
            passed,
            invitationsSent,
            nextReminderDay,
            s.shareKey ?? null,
            s.deleted,
            s.createdAt,
          )
        : await this.database.run(
            `UPDATE trips SET name = ?, from_day = ?, to_day = ?, invitation = ?, members = ?::jsonb, stages = ?::jsonb,
               visits = ?::jsonb, suggestions = ?::jsonb, from_agendas = ?::jsonb, passed = ?::jsonb, invitations_sent = ?::jsonb, next_reminder_day = ?, share_key = ?, deleted = ?, version = ? WHERE id = ? AND version = ?`,
            s.name,
            s.from,
            s.to,
            s.invitation,
            members,
            stages,
            visits,
            suggestions,
            fromAgendas,
            passed,
            invitationsSent,
            nextReminderDay,
            s.shareKey ?? null,
            s.deleted,
            s.version + 1,
            s.id,
            s.version,
          );
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Trips', 'The trip changed since it was read', { tripId: s.id }),
      );
    }
    return Result.ok(undefined);
  }
}
