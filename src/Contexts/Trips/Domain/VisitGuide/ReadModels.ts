import { GuideProgressView } from '@Contexts/Trips/Domain/GuideProgress/GuideProgress';

import { TripPlace } from '@Contexts/Trips/Domain/Trip/DTOs';

import { GuideSource, GuideStep, StepSound } from './DTOs';

/** A visit's guide as its trip's members read it, all of it, at the version a writer saves over (ADR 238). */
export type VisitGuideView = {
  id: string;
  tripId: string;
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
