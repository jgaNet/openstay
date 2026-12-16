import { ExperienceSearch } from '@Contexts/Experiences/Domain/Experience/ExperienceSearch';
import { ExperienceSearchPage, ExperienceView } from '@Contexts/Experiences/Domain/Experience/ReadModels';

/** What the readers of experiences read. Never an aggregate. */
export interface IExperienceQueries {
  /** The experience, whatever its status; null when there is none. */
  findView(id: string): Promise<ExperienceView | null>;
  /**
   * The experiences of an organiser side, whatever their status: those the account drafted for itself, and those of the organisations
   * given, the most recently drafted first, then by id.
   */
  findByOrganisers(accountId: string, organisationIds: string[]): Promise<ExperienceView[]>;
  /**
   * A page of the published experiences within the search's radius of its point (the distance along the surface of the Earth), of its
   * category when it names one, in the search's order: the nearest first, then by id; the page starts after the search's cursor and
   * holds at most its limit, with the cursor of the next page when there are more. The same for everyone.
   */
  searchPublished(search: ExperienceSearch): Promise<ExperienceSearchPage>;
}
