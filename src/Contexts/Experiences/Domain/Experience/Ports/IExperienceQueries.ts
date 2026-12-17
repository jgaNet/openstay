import { ExperienceSearch } from '@Contexts/Experiences/Domain/Experience/ExperienceSearch';
import { ExperienceSearchPage, ExperienceView } from '@Contexts/Experiences/Domain/Experience/ReadModels';
import { OccurrenceView } from '@Contexts/Experiences/Domain/ExperienceOccurrence/ReadModels';

/**
 * What the readers of experiences read. Never an aggregate. Each experience's title and description are read in the best match for
 * the reader's `Accept-Language` among its default language and its translations, else in its default language (ADR 126).
 */
export interface IExperienceQueries {
  /** The experience, whatever its status; null when there is none. */
  findView(id: string, acceptLanguage?: string | null): Promise<ExperienceView | null>;
  /**
   * The experiences of an organiser side, whatever their status: those the account drafted for itself, and those of the organisations
   * given, the most recently drafted first, then by id.
   */
  findByOrganisers(
    accountId: string,
    organisationIds: string[],
    acceptLanguage?: string | null,
  ): Promise<ExperienceView[]>;
  /**
   * A page of the published experiences moderation did not suspend, within the search's radius of its point (the distance along the surface of the Earth), of its
   * category when it names one, in the search's order: the nearest first, then by id; the page starts after the search's cursor and
   * holds at most its limit, with the cursor of the next page when there are more. The same for everyone. A search on dates (local
   * days of each experience's place) keeps an experience with a scheduled occurrence on those days, one open on one of them (a range
   * on its day of the week, not a closed date), or one with neither occurrences ever scheduled nor opening hours (found on every date).
   * A search for free ones keeps the experiences priced free; a ceiling keeps those and the ones priced in its currency at most its
   * price per adult, never converting another currency; an experience never priced is kept by neither.
   */
  searchPublished(search: ExperienceSearch, acceptLanguage?: string | null): Promise<ExperienceSearchPage>;
  /** Every occurrence of the experience, cancelled ones marked so, the first to start first, then by id. */
  findOccurrences(experienceId: string): Promise<OccurrenceView[]>;
  /** The experience's scheduled occurrences that end after `now`, the first to start first, then by id; at most `limit`. */
  findNextOccurrences(experienceId: string, now: Date, limit: number): Promise<OccurrenceView[]>;
}
