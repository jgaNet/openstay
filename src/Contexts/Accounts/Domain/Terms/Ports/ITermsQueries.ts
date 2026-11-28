import { TermsView } from '@Contexts/Accounts/Domain/Terms/TermsReadModels';

/** The versions of the terms as readers read them (request 98): the current one, and any one by its name. */
export interface ITermsQueries {
  findCurrent(): Promise<TermsView | null>;
  findByVersion(version: string): Promise<TermsView | null>;
}
