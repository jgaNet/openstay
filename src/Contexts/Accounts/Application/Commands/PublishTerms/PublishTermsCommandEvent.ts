import { CommandEvent } from '@Architecture/Domain';

/**
 * An administrator publishes a version of the terms (request 98), taking effect at `effectiveAt`, an ISO 8601 date or instant, or as
 * early as the notice allows when it is left out (terms, article 4.2). The name, the text and the date are the domain's to check.
 */
export class PublishTermsCommandEvent extends CommandEvent<{ version: string; text: string; effectiveAt?: string }> {}
