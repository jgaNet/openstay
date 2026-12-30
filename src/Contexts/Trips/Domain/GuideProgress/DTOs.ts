/** Where one traveller is in a visit's guide (ADR 239): theirs alone, kept by the ids of the guide's steps. */
export type GuideProgressSnapshot = {
  id: string;
  version: number;
  tripId: string;
  visitId: string;
  accountId: string;
  /** The step they are at, or null before they start and once every step is done. */
  currentStepId: string | null;
  /** The steps they finished, in the order they finished them. */
  completedStepIds: string[];
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
};
