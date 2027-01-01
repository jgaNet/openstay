/** What kind of publisher a guide's source is: the guide's reader weighs a monument's own site above an encyclopedia's page. */
export const SOURCE_TYPES = [
  'institution',
  'monument',
  'tourism-office',
  'museum',
  'encyclopedia',
  'academic',
  'other',
] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

/** A page a guide was written from: an id the guide's steps name it by, what it is, who publishes it, where it is read. */
export type GuideSource = {
  id: string;
  title: string;
  publisher: string | null;
  url: string;
  type: SourceType;
  /** The day it was read (YYYY-MM-DD), as the writer says it; the server never fetches a source. */
  accessedAt: string | null;
};

/** A point of a guide's walk, when the writer knows where it is. Never made up: a step without one is fine. */
export type GuidePoint = { lat: number; lng: number };

/**
 * A photo of a step (ADR 239), from Wikimedia Commons only: its file's address there, who made it under which licence, and its page.
 * The server never fetches it; a free licence and a known author are what the credit says, as the writer read it.
 */
export type GuidePhoto = { url: string; credit: string; page: string | null };
export const PHOTO_ORIGIN = 'https://upload.wikimedia.org/';

/**
 * One stop of a guide's walk (ADR 238): its id, born here and kept while it is revised, so that where a traveller is in the walk
 * survives a revision; what it tells, what to look at and to know there, the text to listen to, and the sources it was read in.
 */
export type GuideStep = {
  id: string;
  title: string;
  history: string;
  whatToSee: string[];
  whatToKnow: string[];
  /** The text written to be heard; the history is read when there is none. */
  narration: string | null;
  minutes: number | null;
  location: GuidePoint | null;
  /** Its photo, from Wikimedia Commons, when the writer found one of that very place. */
  photo: GuidePhoto | null;
  sourceIds: string[];
};

/** A step as it is given: its id when it is one of the guide's already, none when it is new. */
export type GuideStepInput = Pick<GuideStep, 'title' | 'history'> & {
  sourceIds?: string[] | null;
  id?: string | null;
  narration?: string | null;
  minutes?: number | null;
  location?: GuidePoint | null;
  photo?: { url: string; credit: string; page?: string | null } | null;
  whatToSee?: string[] | null;
  whatToKnow?: string[] | null;
};

export type GuideSourceInput = Omit<GuideSource, 'publisher' | 'type' | 'accessedAt'> & {
  publisher?: string | null;
  type?: SourceType | null;
  accessedAt?: string | null;
};

/** A guide as an assistant or a person writes it, all of it at once. */
export type VisitGuideInput = {
  language: string;
  title: string;
  introduction?: string | null;
  minutes?: number | null;
  steps: GuideStepInput[];
  sources: GuideSourceInput[];
};

/** What a guide says, once checked: its language, its title, its introduction, how long it takes, its steps and its sources. */
export type GuideContent = {
  language: string;
  title: string;
  introduction: string | null;
  minutes: number;
  steps: GuideStep[];
  sources: GuideSource[];
};

/**
 * A step's sound, as the server's voice made it (ADR 240): for what the step said when it was made (its key), the file it is kept as in
 * the store and its public address, how long it lasts, and how many times this narration was asked of the voice. No file yet is a sound
 * still owed, or given up after the attempts.
 */
export type StepVoice = {
  stepId: string;
  key: string;
  file: string | null;
  url: string | null;
  seconds: number | null;
  attempts: number;
};

/** A step's sound as the players read it: where to fetch it and how long it lasts. */
export type StepSound = { url: string; seconds: number };

export type VisitGuideSnapshot = GuideContent & {
  id: string;
  version: number;
  /** The trip whose visit it guides; null while it guides an entry of an agenda (ADR 243). */
  tripId: string | null;
  /** The owner of the agenda whose entry it guides (ADR 243); none while it guides a visit of a trip. */
  ownerId?: string | null;
  visitId: string;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  /** Its steps' sounds (ADR 240); none until the server's voice told them. */
  voices: StepVoice[];
  /**
   * The member to tell once every step is said (the guide-voice-ready storm): who wrote or revised the guide last, while its steps are
   * still being said; null once told, or when the sounds are made again by the server alone.
   */
  announceTo?: string | null;
  /** The id of the card its visit was kept from (ADR 242), the same place for every trip; none for a visit written by hand. */
  sourceId?: string | null;
  /** When its author shared it with the travellers who keep the same card (ADR 242); null while it is its trip's alone. */
  sharedAt?: string | null;
  /**
   * When its author removed it while travellers followed it (ADR 242): it left its own visit and stays to be read by them; null while
   * it is its visit's.
   */
  retiredAt?: string | null;
};

/**
 * How much a guide may say (ADR 238): enough for a long walk read aloud, few enough that a trip's guides stay a reading, not a
 * book. A visit's note keeps its own 2,000 characters; a guide is not a note.
 */
export const GUIDE_LIMITS = {
  steps: 20,
  sources: 30,
  title: 120,
  introduction: 3000,
  history: 5000,
  narration: 5000,
  points: 10,
  point: 300,
  sourceTitle: 200,
  publisher: 120,
  url: 2000,
  credit: 200,
  minutes: 600,
  stepMinutes: 240,
  total: 80000,
} as const;
