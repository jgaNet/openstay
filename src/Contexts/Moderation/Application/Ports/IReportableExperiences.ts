/**
 * What Experiences says of an experience for one account, as Moderation reads it when a report is made (the experience-catalog storm):
 * whether it is shown to anyone, whether the account is on its organiser side, and which account it belongs to. Moderation owns the question; the answer comes from
 * an adapter over Experiences' and Accounts' read models, so each context keeps the rule of who organises and manages what (ADR 65).
 */
export interface ExperienceFacts {
  /** Whether it is shown to anyone: published, and not suspended by moderation. */
  isShown: boolean;
  /**
   * Whether the account is on its organiser side: the account that drafted it for itself, or the owner or a member of the
   * organisation it was drafted for.
   */
  isOrganiser: boolean;
  /** The account it belongs to, the one that drafted it, which a decision is told to and which may appeal it (ADR 154). */
  ownerId: string;
}

export interface IReportableExperiences {
  /** The experience as Experiences states it for the account, or `null` when there is no experience with that id. */
  findExperience(experienceId: string, accountId: string): Promise<ExperienceFacts | null>;
}
