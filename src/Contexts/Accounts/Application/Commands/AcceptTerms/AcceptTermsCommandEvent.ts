import { CommandEvent } from '@Architecture/Domain';

/** The signed-in account accepts a version of the terms (request 98). Only the one in force, or the next one announced, may be accepted. */
export class AcceptTermsCommandEvent extends CommandEvent<{ version: string }> {}
