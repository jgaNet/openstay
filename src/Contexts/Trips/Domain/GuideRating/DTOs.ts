/** A person's stars for a shared guide they took (ADR 242): one per person and guide, from 1 to 5, changed at will. */
export type GuideRatingSnapshot = {
  id: string;
  version: number;
  guideId: string;
  accountId: string;
  stars: number;
  ratedAt: string;
};
