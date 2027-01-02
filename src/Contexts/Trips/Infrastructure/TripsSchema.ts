/**
 * The Trips table (ADR 179). A trip is one row: its members, stages, visits and the visits proposed (ADR 189) the visits that came from an agenda (ADR 193) and the proposals its members passed kept as JSON arrays, saved together at one version. The
 * JSON is read as jsonb to find a trip by a member, a booking or a calendar secret; the invitation is a column of its own, unique, and so is the key of its public link (the storm trip-review), while it is shared.
 */
export const TRIPS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS trips (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    from_day TEXT NOT NULL,
    to_day TEXT NOT NULL,
    invitation TEXT NOT NULL UNIQUE,
    members JSONB NOT NULL,
    stages JSONB NOT NULL,
    visits JSONB NOT NULL,
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  ALTER TABLE trips ADD COLUMN IF NOT EXISTS suggestions JSONB NOT NULL DEFAULT '[]'::jsonb;
  ALTER TABLE trips ADD COLUMN IF NOT EXISTS from_agendas JSONB NOT NULL DEFAULT '[]'::jsonb;
  ALTER TABLE trips ADD COLUMN IF NOT EXISTS passed JSONB NOT NULL DEFAULT '[]'::jsonb;
  ALTER TABLE trips ADD COLUMN IF NOT EXISTS invitations_sent JSONB NOT NULL DEFAULT '[]'::jsonb;
  ALTER TABLE trips ADD COLUMN IF NOT EXISTS next_reminder_day TEXT;
  ALTER TABLE trips ADD COLUMN IF NOT EXISTS share_key TEXT;
  CREATE UNIQUE INDEX IF NOT EXISTS trips_share_key ON trips (share_key) WHERE share_key IS NOT NULL;
  CREATE INDEX IF NOT EXISTS trips_next_reminder ON trips (next_reminder_day COLLATE "C") WHERE next_reminder_day IS NOT NULL;
  CREATE INDEX IF NOT EXISTS trips_members ON trips USING GIN (members jsonb_path_ops);
  CREATE INDEX IF NOT EXISTS trips_stages ON trips USING GIN (stages jsonb_path_ops);
`;

/**
 * The agendas (ADR 193): one row per account, its entries and the things to do its owner passed kept as JSON arrays, saved together at one version. The owner and the
 * calendar secret are columns of their own, unique: a second agenda for one account is refused by the database.
 */
export const AGENDAS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS agendas (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    owner_id TEXT NOT NULL UNIQUE,
    calendar_secret TEXT NOT NULL UNIQUE,
    entries JSONB NOT NULL,
    created_at TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  ALTER TABLE agendas ADD COLUMN IF NOT EXISTS passed JSONB NOT NULL DEFAULT '[]'::jsonb;
`;

/**
 * The guides of visits (ADR 238): one row per visit, what it says kept as one JSON document, saved at one version. The visit is a
 * column of its own, unique: a second guide for one visit is refused by the database.
 *
 * A guide written while it was a field of its visit moves here once (VISIT_GUIDES_FROM_VISITS): its steps become steps telling their
 * text, its sources s1, s2… cited by every step, its language French; the field leaves the visit.
 */
export const VISIT_GUIDES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS visit_guides (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    trip_id TEXT NOT NULL,
    visit_id TEXT NOT NULL UNIQUE,
    content JSONB NOT NULL,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_by TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS visit_guides_trip ON visit_guides (trip_id);
`;

/**
 * A guide's steps' sounds, as the server's voice made them (ADR 240), and whether it still owes one: the sweep reads the guides that
 * owe, never the others. A guide's repository says it when it saves the guide.
 */
export const VISIT_GUIDE_VOICES_SCHEMA = `
  ALTER TABLE visit_guides ADD COLUMN IF NOT EXISTS voices JSONB NOT NULL DEFAULT '[]'::jsonb;
  ALTER TABLE visit_guides ADD COLUMN IF NOT EXISTS voice_owed BOOLEAN NOT NULL DEFAULT false;
  CREATE INDEX IF NOT EXISTS visit_guides_voice_owed ON visit_guides (seq) WHERE voice_owed;
`;

/** The member a guide tells once every step is said (the guide-voice-ready storm). */
export const VISIT_GUIDE_ANNOUNCE_SCHEMA = `
  ALTER TABLE visit_guides ADD COLUMN IF NOT EXISTS voice_announce_to TEXT;
`;

/**
 * A guide shared with the travellers who keep the same card (ADR 242): the card its visit was kept from, when it was shared, and when
 * its author removed it while travellers followed it. A visit keeps one live guide; a retired one stays for those who took it.
 */
export const VISIT_GUIDE_SHARE_SCHEMA = `
  ALTER TABLE visit_guides ADD COLUMN IF NOT EXISTS source_id TEXT;
  ALTER TABLE visit_guides ADD COLUMN IF NOT EXISTS shared_at TEXT;
  ALTER TABLE visit_guides ADD COLUMN IF NOT EXISTS retired_at TEXT;
  CREATE INDEX IF NOT EXISTS visit_guides_shared ON visit_guides (source_id) WHERE shared_at IS NOT NULL;
`;

/**
 * A guide of an entry of an agenda (ADR 243) keeps its agenda's owner instead of a trip, and the progress in it no trip either: the guide
 * follows its entry into a trip and back. The stored guides keep their trip.
 */
export const VISIT_GUIDE_OWNER_SCHEMA = `
  ALTER TABLE visit_guides ADD COLUMN IF NOT EXISTS owner_id TEXT;
  CREATE INDEX IF NOT EXISTS visit_guides_owner ON visit_guides (owner_id) WHERE owner_id IS NOT NULL;
`;

/** A guide, and the progress in it, may have no trip (ADR 243): nothing stored changes, a constraint is loosened. */
export const VISIT_GUIDES_WITHOUT_TRIP: [string, string] = [
  '2027-01-01-visit-guides-without-trip',
  `
  ALTER TABLE visit_guides ALTER COLUMN trip_id DROP NOT NULL;
  ALTER TABLE guide_progress ALTER COLUMN trip_id DROP NOT NULL;
`,
];

/**
 * A visit keeps one live guide (ADR 242): the uniqueness of a guide's visit holds for the guides not retired only, so that a visit whose
 * guide stays for the travellers who took it can be written another. Nothing is lost: a constraint becomes a narrower one.
 */
export const VISIT_GUIDES_ONE_LIVE_PER_VISIT: [string, string] = [
  '2026-12-30-visit-guides-one-live-per-visit',
  `
  CREATE UNIQUE INDEX IF NOT EXISTS visit_guides_live_visit ON visit_guides (visit_id) WHERE retired_at IS NULL;
  ALTER TABLE visit_guides DROP CONSTRAINT IF EXISTS visit_guides_visit_id_key;
`,
];

/**
 * The visits that follow a guide another trip shared (ADR 242), one per visit, and the stars travellers gave the guides they took, one
 * per person and guide: a second of either is refused by the database.
 */
export const SHARED_GUIDES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS taken_guides (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    trip_id TEXT NOT NULL,
    visit_id TEXT NOT NULL UNIQUE,
    guide_id TEXT NOT NULL,
    taken_by TEXT NOT NULL,
    taken_at TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS taken_guides_trip ON taken_guides (trip_id);
  CREATE INDEX IF NOT EXISTS taken_guides_guide ON taken_guides (guide_id);
  CREATE TABLE IF NOT EXISTS guide_ratings (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    guide_id TEXT NOT NULL,
    account_id TEXT NOT NULL,
    stars INTEGER NOT NULL,
    rated_at TEXT NOT NULL,
    version INTEGER NOT NULL,
    UNIQUE (guide_id, account_id)
  );
`;

/** The guides written before the server's voice, in a language it tells, owe their sounds (ADR 240). */
export const VISIT_GUIDES_OWE_VOICES: [string, string] = [
  '2026-12-30-visit-guides-owe-voices',
  `UPDATE visit_guides SET voice_owed = true WHERE split_part(lower(content->>'language'), '-', 1) IN ('fr', 'en')`,
];

/**
 * The attempts counted while no voice could be asked (30 December 2026: the API deployed before the voice's deployable existed, each
 * run counting one against a step) are forgotten once: a step's voice that has no sound goes, and its guide owes that step again.
 */
/** The voice reads its narrations anew (VOICE_READING 2, the owner, 30 December 2026): every guide of its languages owes them again. */
export const VISIT_GUIDES_READ_NUMBERS_ALOUD: [string, string] = [
  '2026-12-30-visit-guides-read-numbers-aloud',
  `UPDATE visit_guides SET voice_owed = true WHERE split_part(lower(content->>'language'), '-', 1) IN ('fr', 'en')`,
];

export const VISIT_GUIDES_FORGET_UNHEARD_ATTEMPTS: [string, string] = [
  '2026-12-30-visit-guides-forget-unheard-attempts',
  `UPDATE visit_guides
      SET voices = (SELECT coalesce(jsonb_agg(v), '[]'::jsonb) FROM jsonb_array_elements(voices) v WHERE v->>'file' IS NOT NULL),
          voice_owed = true
    WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(voices) v WHERE v->>'file' IS NULL)`,
];

/** A guide written while it was a field of its visit moves to its own row, and the field leaves the visit (ADR 238). */
export const VISIT_GUIDES_FROM_VISITS: [string, string] = [
  '2026-12-30-visit-guides-from-visits',
  `
  DO $$
  BEGIN
    IF to_regclass('trips') IS NOT NULL AND EXISTS (
      SELECT 1 FROM trips, jsonb_array_elements(trips.visits) v WHERE jsonb_typeof(v->'guide') = 'object'
    ) THEN
      INSERT INTO visit_guides (id, trip_id, visit_id, content, created_by, created_at, updated_by, updated_at, version)
      SELECT gen_random_uuid()::text, t.id, v->>'id',
        jsonb_build_object(
          'language', 'fr',
          'title', left(v->>'title', 120),
          'introduction', NULL,
          'minutes', GREATEST(1, jsonb_array_length(v->'guide'->'steps') * 3),
          'steps', (
            SELECT jsonb_agg(jsonb_build_object(
              'id', gen_random_uuid()::text, 'title', s->>'title', 'history', s->>'text', 'whatToSee', '[]'::jsonb,
              'whatToKnow', '[]'::jsonb, 'narration', NULL, 'minutes', NULL, 'location', NULL,
              'sourceIds', (SELECT jsonb_agg('s' || n) FROM generate_series(1, jsonb_array_length(v->'guide'->'sources')) n)
            ) ORDER BY i)
            FROM jsonb_array_elements(v->'guide'->'steps') WITH ORDINALITY st(s, i)
          ),
          'sources', (
            SELECT jsonb_agg(jsonb_build_object(
              'id', 's' || i, 'title', COALESCE(NULLIF(src->>'title', ''), src->>'url'), 'publisher', NULL, 'url', src->>'url',
              'type', 'other', 'accessedAt', NULL
            ) ORDER BY i)
            FROM jsonb_array_elements(v->'guide'->'sources') WITH ORDINALITY so(src, i)
          )
        ),
        t.owner_id, t.created_at, t.owner_id, t.created_at, 1
      FROM trips t, jsonb_array_elements(t.visits) v
      WHERE jsonb_typeof(v->'guide') = 'object'
      ON CONFLICT (visit_id) DO NOTHING;
      UPDATE trips SET visits = (
        SELECT jsonb_agg(v - 'guide' ORDER BY i) FROM jsonb_array_elements(trips.visits) WITH ORDINALITY e(v, i)
      )
      WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(trips.visits) v WHERE v->'guide' IS NOT NULL);
    END IF;
  END $$;
`,
];

/**
 * Each traveller's progress in visits' guides (ADR 239): one row per traveller and visit, theirs alone, saved at one version. The
 * visit and the account are unique together: a second progress for one traveller in one guide is refused by the database.
 */
export const GUIDE_PROGRESS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS guide_progress (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    trip_id TEXT NOT NULL,
    visit_id TEXT NOT NULL,
    account_id TEXT NOT NULL,
    current_step_id TEXT,
    completed_step_ids JSONB NOT NULL,
    started_at TEXT,
    completed_at TEXT,
    updated_at TEXT NOT NULL,
    version INTEGER NOT NULL,
    UNIQUE (visit_id, account_id)
  );
  CREATE INDEX IF NOT EXISTS guide_progress_trip ON guide_progress (trip_id, account_id);
`;

/**
 * The trips whose members asked for a reminder before the reminders were told on their devices (the storm visit-reminder-push) are
 * read once by the sweep: their next reminder is not known yet, so their first day stands for it, which no visit precedes. The sweep
 * then saves the day it is.
 */
export const TRIPS_NEXT_REMINDER_DAY: [string, string] = [
  '2026-12-31-trips-next-reminder-day',
  `
  UPDATE trips SET next_reminder_day = from_day
    WHERE next_reminder_day IS NULL AND NOT deleted
      AND jsonb_path_exists(members, '$[*].reminders.* ? (@ > 0)');
  `,
];
