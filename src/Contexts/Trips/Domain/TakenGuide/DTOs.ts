/** A visit that follows a guide another trip shared (ADR 242): which guide, who took it and when. */
export type TakenGuideSnapshot = {
  id: string;
  version: number;
  tripId: string;
  visitId: string;
  guideId: string;
  takenBy: string;
  takenAt: string;
};

/** What taking a shared guide must know of the guide: whose trip it is, the card it was written for, whether it is still shared. */
export type GuideOffered = { id: string; tripId: string; sourceId: string | null; shared: boolean };
