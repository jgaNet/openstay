import { CommandEvent } from '@Architecture/Domain';

/** An administrator publishes a version of the terms (request 98). The name and the text are the domain's to check. */
export class PublishTermsCommandEvent extends CommandEvent<{ version: string; text: string }> {}
