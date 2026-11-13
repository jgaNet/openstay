import { CommandEvent } from '@Architecture/Domain';

/** The signed-in account accepts a version of the terms (request 98). Only the current one may be accepted. */
export class AcceptTermsCommandEvent extends CommandEvent<{ version: string }> {}
