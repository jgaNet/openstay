import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { GuideContent, StepVoice, VisitGuideSnapshot } from '@Contexts/Trips/Domain/VisitGuide/DTOs';
import { IVisitGuideRepository } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideRepository';
import { VisitGuide } from '@Contexts/Trips/Domain/VisitGuide/VisitGuide';

import {
  VISIT_GUIDE_ANNOUNCE_SCHEMA,
  VISIT_GUIDE_VOICES_SCHEMA,
  VISIT_GUIDES_FROM_VISITS,
  VISIT_GUIDES_FORGET_UNHEARD_ATTEMPTS,
  VISIT_GUIDES_OWE_VOICES,
  VISIT_GUIDES_READ_NUMBERS_ALOUD,
  VISIT_GUIDES_SCHEMA,
} from './TripsSchema';

/** One guide row, as the database keeps it (ADR 238). */
export type VisitGuideRow = {
  id: string;
  trip_id: string;
  visit_id: string;
  content: GuideContent;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
  version: number;
  voices: StepVoice[];
  voice_announce_to: string | null;
};

/** A row as the guide it was saved as, with its version. */
export function visitGuideSnapshotOf(row: VisitGuideRow): VisitGuideSnapshot {
  return {
    id: row.id,
    version: row.version,
    tripId: row.trip_id,
    visitId: row.visit_id,
    ...row.content,
    // A step saved before steps had a photo has none (ADR 239).
    steps: row.content.steps.map(s => ({ ...s, photo: s.photo ?? null })),
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
    voices: row.voices ?? [],
    announceTo: row.voice_announce_to ?? null,
  };
}

/** The guides in the database, read as the aggregates they make and saved at the version they were read at. */
export class PostgresVisitGuides implements IVisitGuideRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('trips', VISIT_GUIDES_SCHEMA);
    database.migration(VISIT_GUIDES_FROM_VISITS[0], 'trips', VISIT_GUIDES_FROM_VISITS[1]);
    database.declare('trips', VISIT_GUIDE_VOICES_SCHEMA);
    database.declare('trips', VISIT_GUIDE_ANNOUNCE_SCHEMA);
    database.migration(VISIT_GUIDES_OWE_VOICES[0], 'trips', VISIT_GUIDES_OWE_VOICES[1]);
    database.migration(VISIT_GUIDES_FORGET_UNHEARD_ATTEMPTS[0], 'trips', VISIT_GUIDES_FORGET_UNHEARD_ATTEMPTS[1]);
    database.migration(VISIT_GUIDES_READ_NUMBERS_ALOUD[0], 'trips', VISIT_GUIDES_READ_NUMBERS_ALOUD[1]);
  }

  /** The guides that still owe a step's sound (ADR 240), the oldest first, at most `limit`. */
  async owingVoices(limit: number): Promise<VisitGuide[]> {
    const rows = await this.database.all<VisitGuideRow>(
      'SELECT * FROM visit_guides WHERE voice_owed ORDER BY seq LIMIT ?',
      limit,
    );
    return rows.map(row => VisitGuide.fromSnapshot(visitGuideSnapshotOf(row)));
  }

  async findByVisit(visitId: string): Promise<VisitGuide | null> {
    const row = await this.database.get<VisitGuideRow>('SELECT * FROM visit_guides WHERE visit_id = ?', visitId);
    return row ? VisitGuide.fromSnapshot(visitGuideSnapshotOf(row)) : null;
  }

  async findByTrip(tripId: string): Promise<VisitGuide[]> {
    const rows = await this.database.all<VisitGuideRow>(
      'SELECT * FROM visit_guides WHERE trip_id = ? ORDER BY seq',
      tripId,
    );
    return rows.map(row => VisitGuide.fromSnapshot(visitGuideSnapshotOf(row)));
  }

  async save(guide: VisitGuide): Promise<IResult<undefined>> {
    const s = guide.toSnapshot();
    const content: GuideContent = {
      language: s.language,
      title: s.title,
      introduction: s.introduction,
      minutes: s.minutes,
      steps: s.steps,
      sources: s.sources,
    };
    // Whether the server's voice still owes it a step's sound: the sweep reads only those (ADR 240).
    const owed = guide.owedNarrations().length > 0;
    let changes: number;
    if (guide.removed) {
      if (s.version === 0) return Result.ok(undefined);
      changes = await this.database.run('DELETE FROM visit_guides WHERE id = ? AND version = ?', s.id, s.version);
    } else if (s.version === 0) {
      changes = await this.database.run(
        `INSERT INTO visit_guides (id, trip_id, visit_id, content, created_by, created_at, updated_by, updated_at, version, voices, voice_owed, voice_announce_to)
         VALUES (?, ?, ?, ?::jsonb, ?, ?, ?, ?, 1, ?::jsonb, ?, ?) ON CONFLICT DO NOTHING`,
        s.id,
        s.tripId,
        s.visitId,
        JSON.stringify(content),
        s.createdBy,
        s.createdAt,
        s.updatedBy,
        s.updatedAt,
        JSON.stringify(s.voices),
        owed,
        s.announceTo ?? null,
      );
    } else {
      changes = await this.database.run(
        `UPDATE visit_guides SET content = ?::jsonb, updated_by = ?, updated_at = ?, version = ?, voices = ?::jsonb, voice_owed = ?, voice_announce_to = ?
         WHERE id = ? AND version = ?`,
        JSON.stringify(content),
        s.updatedBy,
        s.updatedAt,
        s.version + 1,
        JSON.stringify(s.voices),
        owed,
        s.announceTo ?? null,
        s.id,
        s.version,
      );
    }
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Trips', 'The guide changed since it was read', { guideId: s.id }),
      );
    }
    return Result.ok(undefined);
  }
}
