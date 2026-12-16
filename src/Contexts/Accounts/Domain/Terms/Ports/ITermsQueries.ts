import { TermsView, UpcomingTermsView } from '@Contexts/Accounts/Domain/Terms/TermsReadModels';

/**
 * The versions of the terms as readers read them (request 98): the one in force at an instant, the next one announced after it, and
 * any one by its name.
 */
export interface ITermsQueries {
  /** The version that took effect last at `at`, of two at the same instant the one published last; null while none is in force. */
  findInForce(at: Date): Promise<TermsView | null>;
  /** The first version to take effect after `at`, of two at the same instant the one published first; null when none is announced. */
  findUpcoming(at: Date): Promise<UpcomingTermsView | null>;
  findByVersion(version: string): Promise<TermsView | null>;
}
