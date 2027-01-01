import { GuideProgressView } from '@Contexts/Trips/Domain/GuideProgress/GuideProgress';

import { TripPlace } from '@Contexts/Trips/Domain/Trip/DTOs';

import { GuideSource, GuideStep, StepSound } from './DTOs';

/** A visit's guide as its trip's members read it, all of it, at the version a writer saves over (ADR 238). */
export type VisitGuideView = {
  id: string;
  /** The trip whose visit it guides; null for the guide of an entry of the reader's agenda (ADR 243), `visitId` the entry's id. */
  tripId: string | null;
  visitId: string;
  version: number;
  language: string;
  title: string;
  introduction: string | null;
  minutes: number;
  /** Its steps, each with its sound when the server's voice told it (ADR 240). */
  steps: (GuideStep & { sound: StepSound | null })[];
  /** Whether the server's voice still owes one of its steps a sound (ADR 241): a player asks again until it owes none. */
  voicing: boolean;
  sources: GuideSource[];
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  /** The visit's place, as the trip keeps it: where a step that gives no point of its own is shown on a map. */
  place: TripPlace | null;
  /** Where the reader is in it: theirs alone (ADR 239). */
  progress: GuideProgressView;
  /** Whether it is shared with the travellers who keep the same card (ADR 242). */
  shared: boolean;
  /** Whether the visit took it from another trip (ADR 242): it is read as its author keeps it, and rated by those who took it. */
  taken: boolean;
  /** Whether the reader may share it, or stop sharing it: they wrote it, for a visit kept from a card (ADR 242). */
  mayShare: boolean;
  /** Its author's first name, for a guide the visit took (ADR 242); null for the trip's own. */
  author: string | null;
  /** How it is rated by those who took it (ADR 242). */
  rating: GuideRatingView;
  /** The stars the reader gave it, for a guide the visit took (ADR 242); null before they rated it. */
  myStars: number | null;
};

/** How a shared guide is rated by those who took it (ADR 242): the average of their stars, none before anyone rated it, and how many. */
export type GuideRatingView = { average: number | null; count: number };

/**
 * A guide another trip shared of the card a visit was kept from (ADR 242): enough to choose it — its title, language and length, whether
 * the server's voice tells it, its author's first name and its rating; never its author's trip nor its dates.
 */
export type SharedGuideCard = {
  guideId: string;
  language: string;
  title: string;
  steps: number;
  minutes: number;
  voiced: boolean;
  author: string | null;
  rating: GuideRatingView;
};

/** What a trip says of a visit's guide: enough to show there is one and how long it is, never its text (ADR 238). */
export type VisitGuideSummary = {
  guideId: string;
  language: string;
  title: string;
  steps: number;
  minutes: number;
  version: number;
  /** How many of its steps the reader finished (ADR 239). */
  completedSteps: number;
};
