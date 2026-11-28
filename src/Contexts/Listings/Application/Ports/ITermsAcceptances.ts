import { TermsStanding } from '@Contexts/Listings/Domain/Listing/AcceptedTerms';

/**
 * Whether the caller accepted the terms in force (request 98): Accounts' fact, answered from Accounts' read model. Listings owns the
 * question and decides what it refuses; the answer is the current version and the one the account accepted, each or null.
 */
export interface ITermsAcceptances {
  of(accountId: string): Promise<TermsStanding>;
}
